/**
 * The desktop app's screenshots for docs/desktop.md (docs/screenshots/desktop-*.png), as the TUI's
 * come from scripts/screenshots.ts: macOS only, from the dev app in a release look.
 *
 *   bun apps/desktop/scripts/screenshots.ts
 *
 * It seeds a fresh throwaway sedge home (/tmp/sedge-shots: never ~/.sedge) with believable demo
 * data under neutral names (~/projects/garden; agents sedge, ci and research; a files watcher, a
 * GitHub CI signal and Telegram; memory; a held approval), answers every model call with a scripted
 * stand-in (scripts/screenshots/fakes.ts, as a local Ollama would serve it) and every Telegram
 * and GitHub call with a fake, starts the dev app with `--screenshots` (no DEV badge, a 1280x800
 * window), drives it through its dev command file, captures only its window at 2x, and compresses
 * each image losslessly with oxipng (pinned in package.json). Rerun it after changing what the
 * app shows.
 */
import { demoDaemon } from '../../cli/scripts/demo-daemon';
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import optimise, { init } from '@jsquash/oxipng/optimise.js';
import { startFakes } from './screenshots/fakes';
import { chores, garden } from './screenshots/garden';

if (process.platform !== 'darwin') throw new Error('The desktop screenshots are taken on macOS.');
const here = resolve(import.meta.dirname, '..');
const repo = resolve(here, '../..');
const docs = join(repo, 'docs', 'screenshots');
const HOME = '/tmp/sedge-shots';
if (!HOME.startsWith('/tmp/')) throw new Error('A throwaway home only.');
const USER = join(HOME, 'home');
// sedge's home inside the demo user's, so paths read ~/.sedge and ~/projects/garden.
const SEDGE_HOME = join(USER, '.sedge');
// pi's folder where the dev build looks for it (configure.ts: <sedge home>/pi-agent).
const AGENT = join(SEDGE_HOME, 'pi-agent');
const GARDEN = join(USER, 'projects', 'garden');
const APP_DATA = join(SEDGE_HOME, 'desktop');
const realHome = process.env.HOME ?? '';
// Only what the tools need from this shell: none of its keys, tokens or accounts (an HF_TOKEN in
// it would show up as a signed-in provider).
const pass = ['PATH', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM', 'USER', 'SHELL'];
const env: Record<string, string> = {
    ...Object.fromEntries(
        pass.filter((k) => process.env[k]).map((k) => [k, process.env[k] as string]),
    ),
    SEDGE_HOME: SEDGE_HOME,
    SEDGE_CODING_AGENT_DIR: AGENT,
    PI_CODING_AGENT_DIR: AGENT,
    SEDGE_SECRET_STORE: 'file',
    SEDGE_NO_UPDATE: '1',
    // The toolchain the dev app builds its native module with stays the user's.
    RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(realHome, '.rustup'),
    CARGO_HOME: process.env.CARGO_HOME ?? join(realHome, '.cargo'),
    HOME: USER,
};
const version = (
    JSON.parse(readFileSync(join(repo, 'apps/cli/package.json'), 'utf8')) as {
        version: string;
    }
).version;
const cli = ['bun', '--define', `SEDGE_VERSION="${version}"`, join(repo, 'apps/cli/src/main.ts')];
const log = (line: string) => console.log(`· ${line}`);

// Another dev build of this checkout would be the same program: quit it first. Others (another
// checkout's) may stay open: the window shot is found by this run's process.
const running = Bun.spawnSync([
    'pgrep',
    '-f',
    join(here, 'target', 'debug', 'nsh-app-sedge-native-macos-host'),
])
    .stdout.toString()
    .trim();
if (running) throw new Error('A dev build of this checkout is running: quit it first.');

// ── The throwaway home ─────────────────────────────────────────────────────────────────────────
rmSync(HOME, { recursive: true, force: true });
const write = (path: string, text: string) => {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, text);
};
// A local demo extension with no onboarding command. The setup buttons
// come from the chat's own command list, with no third-party install.
const journal = join(AGENT, 'extensions', 'plant-journal.ts');
write(
    journal,
    `/** Keep watering notes and reminders for the plants in your garden. */
export default function(pi) {
    pi.registerCommand('journal', {
        description: [
            '/journal connect — Choose a notebook to store your plant notes.',
            '/journal config — Set your preferred units for rain and temperature.',
            '/journal status — Check which notebook is connected.',
        ].join('\\n'),
        handler: (_args,ctx) => ctx.ui.notify('This example uses the garden notebook.', 'info'),
    });
}
`,
);
write(
    join(AGENT, 'models.json'),
    JSON.stringify({
        providers: {
            ollama: {
                name: 'Ollama',
                baseUrl: 'http://127.0.0.1:4999/v1',
                api: 'openai-completions',
                apiKey: 'demo',
                models: [
                    { id: 'qwen3-coder:30b', name: 'Qwen3 Coder 30B', reasoning: true },
                    { id: 'gpt-oss:20b', name: 'GPT OSS 20B', reasoning: true },
                ],
            },
        },
    }),
);
write(
    join(AGENT, 'settings.json'),
    JSON.stringify({ defaultProvider: 'ollama', defaultModel: 'qwen3-coder:30b' }),
);
write(
    join(SEDGE_HOME, 'config.json'),
    JSON.stringify(
        {
            model: 'ollama/qwen3-coder:30b',
            notifications: { system: 'never' },
            look: { icon: '🌿', color: '#3fb950' },
            agents: {
                ci: {
                    icon: '🚦',
                    color: '#d29922',
                    purpose:
                        'Watches CI and the release branch of garden-app, and fixes what it can.',
                    permissions: { bash: 'ask' },
                    limits: { dailyTokens: 400000, dailyCost: 5 },
                },
                research: {
                    icon: '🔎',
                    color: '#58a6ff',
                    purpose: 'Reads up on a question and writes a short brief with its sources.',
                    permissions: { bash: 'deny' },
                },
            },
        },
        null,
        2,
    ),
);
write(
    join(SEDGE_HOME, 'memory', 'MEMORY.md'),
    '# Memory\n\n- [Projects](projects.md)\n- [How I like things](preferences.md)\n',
);
write(
    join(SEDGE_HOME, 'memory', 'projects.md'),
    '# Projects\n\n- **garden**: the garden-app repo, ~/projects/garden. Tests with `bun test`; deploys to staging with `bun run deploy:staging`.\n- Release notes go in CHANGELOG.md, newest first.\n',
);
write(
    join(SEDGE_HOME, 'memory', 'preferences.md'),
    '# How I like things\n\n- Short answers first, details after.\n- Tell me on Telegram when CI on main breaks; anything else can wait for the morning.\n',
);
write(
    join(SEDGE_HOME, 'memory', 'agents', 'ci', 'MEMORY.md'),
    '# Memory\n\n- Flaky: `frost.test.ts` times out on cold runners; rerun once before reporting.\n',
);
write(
    join(GARDEN, 'README.md'),
    '# garden\n\nWatering, frost alerts and a harvest log for the allotment.\n',
);
write(
    join(GARDEN, 'src', 'schedule.ts'),
    'export const waterings = (rainedMm: number) => (rainedMm > 5 ? 2 : 3);\n',
);
write(
    join(GARDEN, 'test', 'watering.test.ts'),
    "import { expect, test } from 'bun:test';\nimport { waterings } from '../src/schedule';\ntest('tomato bed gets three waterings a week', () => expect(waterings(8)).toBe(3));\n",
);
write(
    join(GARDEN, 'logs', 'test.log'),
    [
        'bun test v1.2.0',
        '',
        'test/watering.test.ts:',
        '✗ tomato bed gets three waterings a week [2.10ms]',
        '  Expected: 3',
        '  Received: 2',
        '',
        ' 11 pass',
        ' 1 fail',
    ].join('\n'),
);
write(join(GARDEN, 'notes', 'harvest.md'), '# Harvest\n\n- 12 Nov: 2 kg leeks\n');
write(
    join(APP_DATA, '.prefs.json'),
    JSON.stringify({
        onboarded: true,
        projects: [GARDEN],
        startAtLogin: false,
        updateChecks: false,
    }),
);

// ── The stand-ins, the daemon, the kinds ───────────────────────────────────────────────────────
// Hold the stand-in's reply while capturing the in-progress turn. The tools
// run in the actual project chat and the app decides how to group them.
const inspected = Promise.withResolvers<void>();
const finishTurn = Promise.withResolvers<void>();
const fakes = startFakes(4999, () => {
    inspected.resolve();
    return finishTurn.promise;
});
const fake = `http://127.0.0.1:${fakes.port}`;
log(`stand-in model and services on ${fake}`);
const daemon = Bun.spawn([...cli, 'start', '--foreground'], {
    env,
    stdout: Bun.file(join(HOME, 'daemon.out')),
    stderr: Bun.file(join(HOME, 'daemon.out')),
});
const sedge = demoDaemon(SEDGE_HOME);
for (let i = 0; ; i++) {
    if (existsSync(sedge.socket)) break;
    if (i > 120) throw new Error('the daemon did not start; see /tmp/sedge-shots/daemon.out');
    await Bun.sleep(500);
}
await Bun.sleep(1500);
log('daemon up');

for (const pkg of ['local', 'github', 'telegram', 'mail']) {
    const install = Bun.spawnSync([...cli, 'install', join(repo, 'packages', pkg)], { env });
    if (install.exitCode !== 0)
        throw new Error(`installing ${pkg} failed: ${install.stderr.toString()}`);
    log(`installed @sedge-hq/${pkg}`);
}
const connect = sedge.connect;
await connect({
    name: 'garden-notes',
    kind: 'files',
    settings: { path: join(GARDEN, 'notes') },
    instruction: 'When a note changes, keep the harvest totals in memory up to date.',
    debounce: '2m',
});
await connect({
    name: 'ci',
    kind: 'github-ci',
    settings: { repo: 'garden-co/garden-app', branch: 'main', api: fake },
    // The ci agent handles its failures.
    agent: 'ci',
    secrets: { token: 'demo-token' },
    instruction:
        "Look at the failed run's log, tell me what broke and who pushed it, and suggest a fix.",
});
// A local alert before pairing a messaging app. Its copy stays in Inbox after the
// temporary watch is removed, even with Telegram connected later.
await connect({
    name: 'seed-orders',
    kind: 'files',
    settings: { path: join(GARDEN, 'logs') },
    reaction: { send: 'Your seed order is ready. Pick it up from the nursery before 5 pm.' },
});
await sedge.emit('seed-orders', 'New file: ready-for-pickup.pdf');
await sedge.disconnect('seed-orders');
await connect({
    name: 'telegram',
    kind: 'telegram',
    settings: { api: fake },
    secrets: { token: '1:demo' },
});
log('connected garden-notes, ci and telegram');
await sedge.setValue('mode', 'home');
await sedge.setValue('frost_risk', true);

// Work in sedge's own conversations: a reply, a brief, a held shell command.
const prompt = (text: string, agent?: string) => sedge.prompt(text, GARDEN, agent);
await prompt('Watch CI and tell me when main breaks');
await prompt('Brief me on soil mixes for raised beds', 'research');
await prompt('Deploy garden-app to staging when the tests pass', 'ci');
// A CI failure through the signal: a run nobody watches asks before its shell command.
Bun.spawnSync(
    [...cli, 'emit', 'ci', 'CI failed on main of garden-co/garden-app: test (watering schedule)'],
    { env },
);
let held = false;
for (let i = 0; i < 90 && !held; i++) {
    held = (await sedge.approvals()).length > 0;
    if (!held) await Bun.sleep(1000);
}
if (!held) throw new Error('no call was held for approval; see /tmp/sedge-shots/daemon.out');
log('a shell command is waiting for approval');
// After the failure above reached the ci agent: from here on the workflow takes ci's events.
// A workflow on the ci signal: decide how bad a failure is, ask before paging, or note it.
await sedge.saveWorkflow('ci-triage', {
    title: 'CI triage',
    icon: '🚨',
    color: '#f85149',
    description: 'Failed CI runs: decide how bad, ask before paging on-call.',
    nodes: {
        start: { type: 'start', signal: 'ci', title: "ci's events", x: 20, y: 110 },
        how: {
            type: 'decide',
            question: 'An outage, or can it wait?',
            answers: ['outage', 'later'],
            x: 280,
            y: 110,
        },
        page: { type: 'approve', question: 'Page on-call about: {{event.text}}?', x: 540, y: 20 },
        paged: { type: 'notify', text: 'Paged on-call: {{event.text}}', x: 800, y: 20 },
        note: {
            type: 'remember',
            name: 'last_ci_failure',
            value: '{{event.text}}',
            x: 540,
            y: 250,
        },
    },
    edges: [
        { from: 'start', to: 'how' },
        { from: 'how', out: 'outage', to: 'page' },
        { from: 'how', out: 'later', to: 'note' },
        { from: 'page', out: 'yes', to: 'paged' },
    ],
});
log('saved the ci-triage workflow');

// Capture the gallery before the demo has made anything.
async function addDemoApps() {
    // The Kanban board from sedge's own skill and a garden dashboard.
    const skill = await Bun.file(join(repo, 'skills/sedge-apps/SKILL.md')).text();
    const board = /```html\n([\s\S]*?)```/.exec(skill)![1]!;
    await sedge.saveApp(
        'releases',
        {
            title: 'Garden 0.9',
            description: 'Release checklist for the garden app',
            signal: {},
            size: { w: 32, h: 12 },
        },
        board,
    );
    for (const [title, status] of [
        ['Write the release notes', 'doing'],
        ['Check the Windows installer', 'todo'],
        ['Record the demo', 'todo'],
        ['Fix the flaky sandbox test', 'done'],
        ['Add frost alerts', 'done'],
        ['Update the field guide', 'doing'],
        ['Test offline mode', 'todo'],
        ['Check the rain sensor', 'done'],
        ['Schedule the announcement', 'todo'],
        ['Verify harvest totals', 'done'],
    ] as const)
        await sedge.writeApp('releases', { title, status });
    for (const { app, title, html, w, h } of garden)
        await sedge.saveApp(app, { title, sidebar: false, size: { w, h } }, html);
    for (const task of chores) await sedge.writeApp('chores', task);
    await sedge.saveDashboard('garden', {
        title: 'Kitchen garden',
        description: 'Greenhouse readings, harvest and daily care',
        icon: '🌱',
        color: '#307553',
        tiles: garden.map(({ app, x, y, w, h }) => ({ app, x, y, w, h })),
        background: { fill: '#000000' },
    });
    await sedge.saveWorkflow('garden-notebook', {
        title: 'Garden notebook',
        icon: '🌱',
        color: '#307553',
        description: 'Sort new garden notes into tasks and harvest records.',
        nodes: {
            start: { type: 'start', signal: 'garden-notes', title: 'New garden note' },
            sort: {
                type: 'decide',
                title: 'Sort the note',
                question: 'What kind of note is this?',
                answers: ['task', 'harvest'],
            },
            list: {
                type: 'app',
                title: 'Add to today’s list',
                app: 'chores',
                action: 'add',
                record: '{"title":"{{event.text}}"}',
            },
            log: {
                type: 'agent',
                title: 'Record the harvest',
                instruction: 'Add the crop and weight to my harvest log.',
            },
            check: {
                type: 'notify',
                title: 'Ask me to review',
                text: 'A new garden note needs your attention.',
            },
        },
        edges: [
            { from: 'start', to: 'sort' },
            { from: 'sort', out: 'task', to: 'list' },
            { from: 'sort', out: 'harvest', to: 'log' },
            { from: 'sort', out: 'unsure', to: 'check' },
        ],
    });
    log('saved the release board, garden dashboard and notebook workflow');
}
Bun.spawnSync(
    [
        ...cli,
        'emit',
        'ci',
        'CI failed on main of garden-co/garden-app: build (deploy step timed out)',
    ],
    { env },
);

// ── The app ────────────────────────────────────────────────────────────────────────────────────
Bun.spawnSync(['bun', 'scripts/configure.ts', 'dev', '--home', SEDGE_HOME, '--screenshots'], {
    cwd: here,
    env,
    stdout: 'inherit',
});
const winid = join(HOME, 'winid');
Bun.spawnSync(['swiftc', '-O', '-o', winid, join(here, 'scripts/screenshots/winid.swift')], {
    stdout: 'inherit',
    stderr: 'inherit',
});
// A display that sleeps mid-run captures the window empty: keep it awake until this script ends.
Bun.spawn(['caffeinate', '-d', '-w', String(process.pid)]);
const appLog = join(HOME, 'app.out');
const app = Bun.spawn(['nsh', 'run', '.'], {
    cwd: here,
    env,
    stdout: Bun.file(appLog),
    stderr: Bun.file(appLog),
});
for (let i = 0; ; i++) {
    if (existsSync(appLog) && readFileSync(appLog, 'utf8').includes('daemon: answering')) break;
    // The first run after a Native Shell upgrade builds its development host: many minutes.
    if (i > 3600) throw new Error(`the app did not start; see ${appLog}`);
    if (app.exitCode !== null) throw new Error(`the app stopped; see ${appLog}`);
    await Bun.sleep(500);
}
log('app up');
/** This run's development host: other dev builds of the app may be open, and only this one is shot. */
const hostPid = () =>
    Bun.spawnSync(['pgrep', '-f', join(here, 'target', 'debug', 'nsh-app-sedge-native-macos-host')])
        .stdout.toString()
        .trim()
        .split('\n')[0] ?? '';

/** SHOTS_SLOW=4: waits four times as long for each step, on a busy machine. */
const SLOW = Number(process.env.SHOTS_SLOW ?? 1);
const command = async (cmd: Record<string, unknown>, wait = 3) => {
    // The desktop polls and removes the command before dispatch. Never
    // replace a pending navigation with the next step (e.g. tidyTabs).
    const path = join(APP_DATA, 'demo-cmd.json');
    const pending = path + '.new';
    writeFileSync(pending, JSON.stringify(cmd));
    renameSync(pending, path);
    const deadline = Date.now() + 20_000;
    while (existsSync(path)) {
        if (app.exitCode !== null || Date.now() > deadline)
            throw new Error('The app did not receive ' + JSON.stringify(cmd));
        await Bun.sleep(50);
    }
    await Bun.sleep(wait * 1000 * SLOW);
};
await init(
    await WebAssembly.compile(
        readFileSync(join(here, 'node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm')),
    ),
);
// Targeted retakes still walk the same path. Keep the other manual pictures intact.
const only = new Set(Bun.argv.slice(2));
const taken: string[] = [];
let previous: Buffer | undefined;
// A native window can be ready before its web views. Wait for content in every tile.
const waitForPage = async (app: string) => {
    for (let attempt = 0; attempt < 8; attempt++) {
        const result = (await sedge.checkPage(app).catch(() => null)) as {
            widths?: number[];
            problems?: string[];
        } | null;
        if (result?.widths?.length) return result.problems ?? [];
        await Bun.sleep(400);
    }
    throw new Error(
        `No content rendered in ${app}. Check the demo app before replacing its screenshot.`,
    );
};
const shot = async (name: string, cmd: Record<string, unknown>, wait = 4, pages: string[] = []) => {
    await command(cmd, wait);
    await command({ tidyTabs: true }, pages.length ? 0.5 : 1.5);
    if (only.size && !only.has(name)) return;
    if (pages.length) {
        await Promise.all(
            pages.map(async (page) => {
                const problems = await waitForPage(page);
                if (problems.length) log(`${page}: ${problems.join(' ')}`);
            }),
        );
        await Bun.sleep(250);
    }
    const id = Bun.spawnSync([winid, 'sedge-native-macos-host', hostPid()])
        .stdout.toString()
        .trim();
    if (!id) throw new Error('the app window was not found');
    const raw = join(HOME, `${name}.png`);
    Bun.spawnSync(['screencapture', '-x', '-o', '-l', id, raw]);
    const input = readFileSync(raw);
    // Each shot shows a different screen; the same picture twice is an empty (unpainted) window.
    if (previous?.equals(input)) throw new Error(`${name}: the same capture as the last one`);
    previous = input;
    const small = await optimise(
        input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength),
        { level: 3 },
    );
    writeFileSync(join(docs, `desktop-${name}.png`), new Uint8Array(small));
    taken.push(`desktop-${name}.png`);
    log(`desktop-${name}.png (${Math.round(small.byteLength / 1024)} KB)`);
};

await command({ window: 'open', onboarding: false, scheme: 'dark' }, 2);
await shot('gallery', { screen: 'apps' });
await shot('new-chat', { screen: 'chat' });
await addDemoApps();
// A chat in the garden project with tool calls, then the release notes in another.
await command({ project: GARDEN }, 3);
await command({ draft: 'Draft release notes for 0.9', send: true }, 6);
await command({ project: GARDEN }, 3);
await command({ draft: 'Why do the tests fail?', send: true }, 1);
try {
    await Promise.race([
        inspected.promise,
        Bun.sleep(30000).then(() => {
            throw new Error('The project chat never finished checking the files.');
        }),
    ]);
    await shot('working', { screen: 'chat' }, 1);
} finally {
    finishTurn.resolve();
}
await shot('chat', { screen: 'chat' }, 4);
await shot('overview', { screen: 'overview' });
await shot('approval', { screen: 'conversations', thread: 'agent:ci' });
await shot('approvals', { tab: 'Approvals' });
await shot('inbox', { tab: 'Inbox', activityAgent: null });
await shot('signals', { screen: 'signals', connectForm: { kind: 'files' } }, 4);
await command({ connectForm: false }, 1);
await shot(
    'mailbox',
    { screen: 'signals', connectForm: { kind: 'mailbox', settings: { folder: 'Garden notices' } } },
    3,
);
await command({ connectForm: false }, 1);
// SHOTS_CHECK=1: a look at what the docs don't show (the edit form, Named values), into /tmp only.
if (process.env.SHOTS_CHECK) {
    for (const [name, cmd] of [
        ['check-edit', { connectForm: { edit: 'ci' } }],
        ['check-values', { connectForm: false, signalsEnd: true }],
    ] as const) {
        await command(cmd, 4);
        const id = Bun.spawnSync([winid, 'sedge-native-macos-host', hostPid()])
            .stdout.toString()
            .trim();
        Bun.spawnSync(['screencapture', '-x', '-o', '-l', id, join(HOME, `${name}.png`)]);
    }
}
// The canvas gets the window's width: the sidebar folds away for this one.
await shot(
    'workflows',
    { sidebar: false, workflow: 'garden-notebook', workflowNode: 'sort', workflowPane: 'step' },
    4,
);
await command({ sidebar: true }, 1);
// A pinned dashboard tile and an open standalone app each have one sidebar row.
await shot('app', { screen: 'app:releases', pinApp: { name: 'chores', pinned: true } }, 0.9, [
    'releases',
]);
await command({ pinApp: { name: 'chores', pinned: false } }, 1);
await shot(
    'dashboard',
    { sidebar: false, screen: 'dashboard:garden' },
    2,
    garden.map(({ app }) => app),
);
await command({ sidebar: true }, 1);
await shot('skills', { skillSearch: 'pdf' }, 6);
await shot('agents', { screen: 'agents' });
await shot('agent', { agentPage: 'ci' });
await shot('models', { screen: 'models' });
// What suits this computer, live from Hugging Face.
await shot('local-models', { screen: 'models', findModel: true }, 8);
await command({ findModel: false }, 1);
await shot('endpoints', { screen: 'models', addEndpoint: 'Microsoft Foundry' }, 3);
await command({ addEndpoint: false }, 1);
await shot('notifications', { settings: 'Notifications' });
await shot('connectors', { ctab: 'All' });
await shot('google-sign-in', { ctab: 'Accounts', account: { provider: 'google' } }, 3);
await command({ account: { close: true } }, 1);
await shot('extensions', { extSearch: 'memory' }, 8);
await shot('extension-setup', { extSearch: 'setup ' + journal });
await shot(
    'manual',
    {
        screen: 'manual',
        manual: { search: 'low battery', read: 'channels-and-signals#signals-by-task/system' },
    },
    5,
);
// Use a real web view here. The headless UI runner can check the tab strip but
// cannot tell if switching tabs recreated a document and lost its form and route.
async function checkAppTabs() {
    const name = 'restore-check';
    await sedge.saveApp(
        name,
        { title: 'Notes', sidebar: false },
        `
        <ui-button><button type="button" id="edit" style="width:240px;height:68px">Edit note</button></ui-button>
        <ui-input><input name="note" aria-label="Note" id="text"></ui-input>
        <style>
            .row { display: flex; gap: 6px; container-type: inline-size; }
            .menu { display: flex; gap: 8px; align-items: flex-start; }
            .menu span { font: 13px/18px sans-serif; } .menu button { height: 32px; }
            .row button { display: inline-flex; justify-content: center; white-space: nowrap; overflow: visible; height: 28px; }
            @container (max-width: 440px) { #done { width: 28px; min-width: 0; } }
        </style>
        <div class="row"><button id="done"><span>Done · Undo</span></button><button>Archive</button></div>
        <div class="menu"><span>Note title</span><button aria-label="Note actions" aria-haspopup="menu">⋯</button></div>
        <script>
        document.querySelector('#edit').onclick = () => {
            history.pushState({}, '', '#/entry/42');
            document.querySelector('#text').value = 'Draft of a note';
            document.querySelector('#text').dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('#edit').textContent = location.hash;
        };
        </script>`,
    );
    await command({ screen: 'app:' + name }, 2);
    const layout = await waitForPage(name);
    if (
        !layout.some((issue) => /Done · Undo.*label outside.*400pt/.test(issue)) ||
        layout.some((issue) => /Archive.*label outside/.test(issue))
    )
        throw new Error(
            'The app check missed a label spilling onto the next control. ' + layout.join(' '),
        );
    if (!layout.some((issue) => /Note title.*off center/.test(issue)))
        throw new Error('The app check missed an off-center menu button. ' + layout.join(' '));
    log('the app check detected a misplaced menu and a label overflowing at 400pt');
    await command({ point: { app: name, click: { x: 50, y: 32 } } }, 2);
    const check = async () => {
        const snapshot = JSON.stringify(await sedge.readPage(name));
        if (!snapshot.includes('Draft of a note') || !snapshot.includes('#/entry/42'))
            throw new Error(
                `The app lost its unsaved note or navigation. ${snapshot.slice(0, 300)}`,
            );
    };
    await check();
    await command({ screen: 'apps' }, 2);
    await command({ screen: 'app:' + name }, 2);
    await check();
    log('an open tab kept its form and page');
    await command({ screen: 'apps' }, 2);
    await sedge.saveApp(
        name,
        { title: 'Notes', sidebar: false },
        `<ui-button><button id="new">New notebook</button></ui-button>
        <script>document.querySelector('#new').onclick = () => history.pushState({}, '', '#/new');</script>`,
    );
    await command({ screen: 'app:' + name }, 2);
    await waitForPage(name);
    for (let attempt = 0; attempt < 10; attempt++) {
        const snapshot = await sedge.readPage(name).catch(() => null);
        if (JSON.stringify(snapshot).includes('New notebook')) {
            log('a changed app updated on return');
            return;
        }
        await Bun.sleep(300);
    }
    throw new Error('The app still shows an old version after a save.');
}
await checkAppTabs();

await shot('choose-model', { onboarding: 0 }, 3);
await shot('approval-settings', { onboarding: 1 }, 3);
await shot('onboarding', { onboarding: 2 }, 3);

// ── Done: tidy up, and the Manual's copies of the screenshots ──────────────────────────────────
app.kill();
await sedge.stop().catch(() => undefined);
daemon.kill();
void fakes.stop(true);
Bun.spawnSync(['bun', 'scripts/configure.ts', 'dev'], { cwd: here, stdout: 'ignore' });
// The old captures this replaces (the disk image's window stays: package.ts's DMG makes it).
for (const file of readdirSync(docs))
    if (
        !only.size &&
        /^desktop-.*\.png$/.test(file) &&
        !taken.includes(file) &&
        file !== 'desktop-dmg.png'
    )
        rmSync(join(docs, file));
Bun.spawnSync(['bun', 'scripts/docs-images.ts'], { cwd: here, stdout: 'inherit' });
for (const name of only) {
    if (!taken.includes(`desktop-${name}.png`)) throw new Error(`Unknown screenshot: ${name}`);
}
log(`${taken.length} screenshots in docs/screenshots`);
process.exit(0);
