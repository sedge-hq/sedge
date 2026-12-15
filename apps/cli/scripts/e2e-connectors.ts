/**
 * Walk the release binary through a real package install, a service incident and removal.
 * Run after bun scripts/build.ts. Only the harness has Bun. Children get an empty PATH and
 * a disposable home. The incident comes from loopback and has a fixed reaction, so this
 * requires no model, provider account, bot token or external message.
 */
import { sedgePaths } from '@sedge-hq/core';
import { OFFICIAL_KINDS } from '@sedge-hq/protocol';
import { Effect } from 'effect';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Daemon, DaemonLive, waitUntil } from '../src/client';

const root = resolve(import.meta.dir, '../../..');
const windows = process.platform === 'win32';
const platform = (windows ? 'windows' : process.platform) + '-' + process.arch;
const exe = process.env.SEDGE_BIN
    ? resolve(process.env.SEDGE_BIN)
    : join(root, 'dist/npm/sedge-' + platform, 'bin', windows ? 'sedge.exe' : 'sedge');
assert(await Bun.file(exe).exists(), 'Build the host binary with bun scripts/build.ts first.');
const home = await mkdtemp(join(tmpdir(), 'sedge kit-'));
const paths = sedgePaths(home);
const empty = join(home, 'empty');
await mkdir(empty);
const env = {
    PATH: empty,
    HOME: home,
    USERPROFILE: home,
    SEDGE_HOME: home,
    SEDGE_SECRET_STORE: 'file',
    // When testing offline, an explicit Bun package cache can supply the dependencies.
    ...(process.env.BUN_INSTALL_CACHE_DIR
        ? { BUN_INSTALL_CACHE_DIR: process.env.BUN_INSTALL_CACHE_DIR }
        : {}),
    SEDGE_NO_UPDATE: '1',
    PI_CODING_AGENT_DIR: join(home, 'pi'),
    APPDATA: join(home, 'appdata'),
    LOCALAPPDATA: join(home, 'local'),
    TMPDIR: tmpdir(),
    TMP: tmpdir(),
    TEMP: tmpdir(),
    ...(windows
        ? {
              SystemRoot: process.env.SystemRoot,
              WINDIR: process.env.WINDIR,
              COMSPEC: process.env.COMSPEC,
          }
        : {}),
};
const invoke = async (extra: Record<string, string>, ...args: string[]) => {
    const child = Bun.spawn([exe, ...args], {
        cwd: home,
        env: { ...env, ...extra },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [code, result, error] = await Promise.all([
        child.exited,
        child.stdout.text(),
        child.stderr.text(),
    ]);
    assert.equal(code, 0, args.join(' ') + '\n' + result + error);
    return result;
};
const run = (...args: string[]) => invoke({}, ...args);

// Simulate a user with an older package installed before this kind was added. A second
// install by kind must find the new version, even when the registry metadata is cached.
async function upgrade() {
    const dir = join(home, 'upgrade');
    const name = '@sedge-hq/web';
    const versions = ['0.3.2', '0.4.0'];
    const files = new Map<string, Uint8Array>();
    for (const version of versions) {
        const archive = new Bun.Archive(
            { 'package/package.json': JSON.stringify({ name, version }) },
            { compress: 'gzip' },
        );
        files.set('/' + version + '.tgz', await archive.bytes());
    }
    let count = 1;
    const registry = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req) {
            const url = new URL(req.url);
            const file = files.get(url.pathname);
            if (file) return new Response(file);
            if (decodeURIComponent(url.pathname) !== '/' + name)
                return new Response('not found', { status: 404 });
            return Response.json({
                name,
                'dist-tags': { latest: versions[count - 1] },
                versions: Object.fromEntries(
                    versions.slice(0, count).map((version) => {
                        const path = '/' + version + '.tgz';
                        return [
                            version,
                            {
                                name,
                                version,
                                dist: {
                                    tarball: url.origin + path,
                                    integrity:
                                        'sha512-' +
                                        createHash('sha512')
                                            .update(files.get(path)!)
                                            .digest('base64'),
                                },
                            },
                        ];
                    }),
                ),
            });
        },
    });
    try {
        const settings = {
            SEDGE_HOME: dir,
            BUN_CONFIG_REGISTRY: registry.url.origin,
            BUN_INSTALL_CACHE_DIR: join(dir, 'cache'),
        };
        const json = join(sedgePaths(dir).packages, 'node_modules', name, 'package.json');
        await invoke(settings, 'install', 'web');
        assert.equal((await Bun.file(json).json()).version, versions[0]);
        count++;
        await invoke(settings, 'install', 'weather');
        assert.equal(
            (await Bun.file(json).json()).version,
            versions[1],
            'Weather needs the new web package',
        );
        console.log('Updated an existing connector package by its new signal name.');
    } finally {
        await registry.stop(true);
    }
}
const rpc = <A, E>(use: (d: Daemon['Service']) => Effect.Effect<A, E>) =>
    Effect.runPromise(
        Effect.flatMap(Daemon, use).pipe(Effect.provide(DaemonLive(paths, { autostart: false }))),
    );
const poll = async (check: () => Promise<boolean>, label: string) => {
    for (let i = 0; i < 120; i++) {
        if (await check()) return;
        await Bun.sleep(100);
    }
    const connections = await rpc(({ client }) => client.Connections());
    throw new Error(label + ' ' + JSON.stringify(connections));
};

/** Exercise the bundled module as installed, where two entrypoints have to share a listener.
 * A channel post is untrusted input. Only the fixed alert should reach the paired chat. */
async function sharedBot() {
    const sent: Array<{ chat_id: number; text: string }> = [];
    const inbox: Array<{ update_id: number; [key: string]: unknown }> = [];
    let watching = false;
    const bot = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        async fetch(req) {
            const body = (await req.json()) as {
                chat_id: number;
                text: string;
                offset?: number;
                allowed_updates?: string[];
            };
            const ok = (result: unknown) => Response.json({ ok: true, result });
            switch (new URL(req.url).pathname.split('/').pop()) {
                case 'getMe':
                    return ok({ id: 1, username: 'demo_bot' });
                case 'getChat':
                    return ok({ id: -10, type: 'channel' });
                case 'getChatMember':
                    return ok({ status: 'member' });
                case 'sendMessage':
                    sent.push({ chat_id: body.chat_id, text: body.text });
                    return ok({ message_id: sent.length });
                case 'getUpdates': {
                    if (body.allowed_updates?.includes('channel_post')) watching = true;
                    await Bun.sleep(70);
                    return ok(inbox.filter((u) => u.update_id >= (body.offset ?? 0)));
                }
                default:
                    return new Response(null, { status: 404 });
            }
        },
    });
    const token = { token: 'demo:only' };
    const settings = { api: bot.url.origin };
    try {
        const result = await rpc(({ client }) =>
            client.Connect({
                name: 'phone',
                kind: 'telegram',
                secrets: token,
                settings,
                instruction: null,
            }),
        );
        const code = new URL(result.invite!).searchParams.get('start');
        assert(code);
        inbox.push({
            update_id: 1,
            message: {
                message_id: 1,
                from: { id: 22 },
                chat: { type: 'private', id: 22 },
                text: '/start ' + code,
            },
        });
        await poll(
            async () => sent.some((m) => m.chat_id === 22 && m.text.startsWith('Paired.')),
            'Telegram did not pair',
        );
        await rpc(({ client }) =>
            client.Connect({
                name: 'updates',
                kind: 'telegram-posts',
                settings: { ...settings, group: '@updates', contains: 'job' },
                secrets: token,
                instruction: null,
                once: true,
                reaction: { send: 'Check the jobs board.' },
            }),
        );
        await poll(async () => watching, 'group updates did not start');
        const post = (id: number, text: string) => ({
            update_id: id,
            channel_post: {
                message_id: id,
                chat: { id: -10, type: 'channel' },
                date: Math.floor(Date.now() / 1000),
                text,
            },
        });
        inbox.push(post(2, 'Schedule'), post(3, 'First job'), post(4, 'Second job'));
        await poll(
            async () => sent.some((m) => m.text === 'Check the jobs board.'),
            'fixed alert was not sent',
        );
        await poll(
            async () =>
                (await rpc(({ client }) => client.Connections())).some(
                    (c) => c.name === 'updates' && c.enabled === false,
                ),
            'one-time signal did not stop',
        );
        const history = await rpc(({ client }) => client.SignalEvents({ name: 'updates' }));
        assert.equal(history.length, 1);
        assert.match(history[0]!.text, /First job/);
        const copy = (await rpc(({ client }) => client.Outbox({ agent: 'main', limit: 10 }))).find(
            (m) => m.alert === 'updates',
        );
        assert.match(copy?.alertSummary ?? '', /First job/);
        assert.deepEqual(sent.slice(1), [{ chat_id: 22, text: 'Check the jobs board.' }]);
        await rpc(({ client }) => client.Disconnect({ name: 'updates' }));
        await rpc(({ client }) => client.Disconnect({ name: 'phone' }));
        console.log(
            'One bot paired privately and delivered exactly one fixed alert from a channel post.',
        );
    } finally {
        await bot.stop(true);
    }
}

let outage = false;
const status = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (req) =>
        new URL(req.url).pathname === '/api/v2/incidents.json'
            ? Response.json({
                  incidents: outage
                      ? [{ id: 'one', name: 'Weather feed', status: 'investigating' }]
                      : [],
              })
            : new Response('not found', { status: 404 }),
});
const log = join(home, 'daemon.log');
await writeFile(paths.config, JSON.stringify({ notifications: { system: 'never' } }));
const daemon = Bun.spawn([exe, 'start', '--foreground'], {
    cwd: home,
    env,
    stdout: Bun.file(log),
    stderr: Bun.file(log),
});
try {
    assert(await Effect.runPromise(waitUntil(paths, true)), 'daemon did not listen');
    assert.match(await run('connectors', 'rain'), /weather/i);
    assert.match(await run('connectors', 'when my website goes down'), /uptime/);
    assert.match(await run('connectors', 'Slack mentions'), /slack-activity/);
    // Only Pi's custom directory is set. The daemon must load the same mcp.json that
    // Connectors edits. Use the release's own runtime so no external tools are needed.
    const server = 'garden';
    const connected = await rpc(({ client }) =>
        client.AddMcpServer({
            name: server,
            server: {
                command: exe,
                args: [join(root, 'packages', 'agent', 'src', 'testing', 'fake-mcp.ts')],
                env: { BUN_BE_BUN: '1', FAKE_MCP_LOG: join(home, 'calls') },
            },
            secrets: {},
        }),
    );
    assert.match(connected, /^ready/);
    const tools = await rpc(({ client }) => client.McpTools({ server }));
    assert(
        tools.some((t) => t.name === 'get_weather'),
        'saved server is missing its tool',
    );
    await rpc(({ client }) => client.RemoveMcpServer({ name: server }));
    console.log('MCP server added and loaded from the custom Pi folder.');

    await upgrade();
    const packages = new Set(OFFICIAL_KINDS.map((k) => k.package));
    for (const name of packages) {
        await run('install', join(root, 'packages', name));
        const kinds = await rpc(({ client }) => client.Kinds());
        for (const k of OFFICIAL_KINDS.filter((k) => k.package === name)) {
            assert(
                kinds.some(
                    (x) =>
                        x.name === k.name && x.type === k.type && x.origin === '@sedge-hq/' + name,
                ),
                'missing ' + k.name,
            );
        }
        console.log(name + ' installed, ' + kinds.length + ' available');
    }
    await sharedBot();
    const bad = await rpc(({ client }) =>
        client.CheckSettings({ kind: 'weather', settings: { location: '95, 50' } }),
    );
    assert.match(bad ?? '', /latitude/);
    const name = 'outages';
    await rpc(({ client }) =>
        client.Connect({
            name,
            kind: 'statuspage',
            settings: { url: status.url.origin },
            secrets: {},
            instruction: null,
            reaction: { set: { outage: true } },
        }),
    );
    await poll(
        async () =>
            (await rpc(({ client }) => client.Connections())).some(
                (c) => c.name === name && c.status.startsWith('Watching incidents'),
            ),
        'initial incident check',
    );
    const enable = (enabled: boolean) =>
        rpc(({ client }) => client.UpdateSignal({ name, enabled }));
    await enable(false);
    outage = true;
    await enable(true);
    const events = () => rpc(({ client }) => client.SignalEvents({ name }));
    await poll(async () => (await events()).length > 0, 'incident was missed after resuming');
    await enable(false);
    await enable(true);
    await poll(
        async () =>
            (await rpc(({ client }) => client.Connections())).some(
                (c) => c.name === name && c.status.startsWith('Watching incidents'),
            ),
        'resumed check',
    );
    const history = await events();
    assert.equal(history.length, 1, 'incident was repeated');
    assert.match(history[0]!.text, /Weather feed/);
    const state = await rpc(({ client }) => client.State());
    assert.equal(
        state.find((item) => item.name === 'outage')?.value,
        true,
        'the fixed reaction did not run',
    );
    assert.equal(
        (await rpc(({ client }) => client.Inbox({ agent: 'main', limit: 10 }))).some(
            (i) => i.source === name,
        ),
        false,
        'a fixed reaction woke the model',
    );
    await rpc(({ client }) => client.Disconnect({ name }));
    // The same host returns a 404 for an ordinary page. No Statuspage API or model
    // is needed to trigger a website alert, even on the very first check.
    await rpc(({ client }) =>
        client.Connect({
            name: 'shop',
            kind: 'uptime',
            settings: { url: status.url.origin + '/shop', failures: 1, events: 'Outages only' },
            secrets: {},
            instruction: null,
            reaction: { set: { shopOnline: false }, send: 'Check the garden shop' },
        }),
    );
    await poll(
        async () =>
            (await rpc(({ client }) => client.State())).some(
                (item) => item.name === 'shopOnline' && item.value === false,
            ),
        'website alert was missed',
    );
    const shop = await rpc(({ client }) => client.SignalEvents({ name: 'shop' }));
    assert.equal(shop.length, 1);
    assert.match(shop[0]!.text, /HTTP 404/);
    const alerts = async () =>
        (await rpc(({ client }) => client.Outbox({ agent: 'main', limit: 10 }))).filter(
            (m) => m.alert === 'shop',
        );
    await poll(
        async () => (await alerts()).some((m) => m.status === 'local'),
        'alert was never saved locally',
    );
    assert.match((await alerts())[0]?.alertSummary ?? '', /HTTP 404/);
    assert.deepEqual(
        (await alerts()).map((m) => [m.text, m.attempts, m.error]),
        [['Check the garden shop', 0, null]],
    );
    assert(
        !(await rpc(({ client }) => client.Inbox({ agent: 'main', limit: 10 }))).some(
            (e) => e.source === 'shop',
        ),
        'a local alert was delivered to the model',
    );
    console.log('One local alert in Inbox. No channel retries or model call.');
    await rpc(({ client }) => client.Disconnect({ name: 'shop' }));
    // Identical wording can describe two separate outages. A change detector
    // compares consecutive values, even when a filter hides the recovery.
    let checks = 0;
    const page = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () => new Response([0, 2].includes(checks++) ? 'Online' : 'Offline'),
    });
    try {
        await rpc(({ client }) =>
            client.Connect({
                name: 'stock',
                kind: 'web-page',
                settings: { url: page.url.href, minutes: 0.001, contains: 'Offline' },
                secrets: {},
                instruction: null,
                reaction: { send: 'Store offline' },
            }),
        );
        await poll(async () => checks >= 6, 'page watch stopped checking');
        const posted = await rpc(({ client }) => client.Outbox({ agent: 'main', limit: 10 }));
        assert.deepEqual(
            posted.filter((m) => m.alert === 'stock').map((m) => m.text),
            ['Store offline', 'Store offline'],
            'missing or repeated alert when the same condition returned',
        );
        console.log('Two outages with identical text generated two alerts.');
        await rpc(({ client }) => client.Disconnect({ name: 'stock' }));
    } finally {
        await page.stop(true);
    }
    await run('uninstall', 'weather');
    const left = await rpc(({ client }) => client.Kinds());
    assert(!left.some((k) => k.origin === '@sedge-hq/web'));
    assert(left.some((k) => k.name === 'calendar-changes'));
    console.log(
        'Passed: no runtimes on PATH, one incident, one website outage, no duplicate or model call, clean removal.',
    );
} catch (error) {
    console.error(
        (
            await Bun.file(log)
                .text()
                .catch(() => '')
        ).slice(-4000),
    );
    throw error;
} finally {
    await status.stop(true);
    if (daemon.exitCode === null) {
        await rpc(({ client }) => client.Shutdown({ restart: false })).catch(() => undefined);
        await Promise.race([daemon.exited, Bun.sleep(2_000)]);
        if (daemon.exitCode === null) daemon.kill();
    }
    await daemon.exited;
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
