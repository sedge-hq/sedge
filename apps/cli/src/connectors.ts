import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { selfCommand } from '@sedge-hq/core';
import {
    type AccountInfo,
    type FieldInfo,
    type KindInfo,
    type OfficialKind,
    OFFICIAL_KINDS,
    alternateSetting,
    settingLabel,
    settingRequired,
    connectorValue,
    CONNECTOR_NAME,
    NAME_HINT,
    mainSetting,
    setupFields,
    suggestedSettings,
    packageSpec,
    searchConnectors,
} from '@sedge-hq/protocol';
import { Effect } from 'effect';
import type { registerAccountTools } from './account-tools';
import { runWithProgress, type WithDaemon } from './connection-tools';
import { askSecret } from './secret-dialog';

type SignIn = ReturnType<typeof registerAccountTools>;
const unused = (prefix: string, items: readonly { name: string }[]) => {
    let name = prefix;
    for (let i = 2; items.some((item) => item.name === name); i++) name = prefix + '-' + i;
    return name;
};

async function choose<T>(ctx: ExtensionContext, title: string, rows: readonly [string, T][]) {
    const answer = await ctx.ui.select(
        title,
        rows.map(([label]) => label),
    );
    return rows.find(([label]) => answer === label)?.[1];
}

/** All browsing is local. Don't need a model, API key or running daemon to find a connector. */
async function browse(ctx: ExtensionContext, query: string) {
    let type: OfficialKind['type'] | undefined;
    if (!query) {
        const what = await choose(ctx, 'What would you like to do?', [
            ['Talk to sedge in a messaging app', 'channel'],
            ['Watch for changes', 'signal'],
            ['Search by task or service', 'search'],
        ] as const);
        if (!what) return;
        if (what === 'search') {
            const search = await ctx.ui.input('Find a connector', 'rain, price drop, slack…');
            if (search === undefined) return;
            query = search.trim();
        } else type = what;
    }
    const found = searchConnectors(query, type);
    if (!found.length) {
        ctx.ui.notify('No match. Try /connectors to browse all channels and signals.', 'info');
        return;
    }
    const pick =
        found.length === 1
            ? found[0]
            : await choose(
                  ctx,
                  type === 'channel' ? 'Choose a place to chat' : 'Choose a connector',
                  found.map((k) => [k.title + '  ·  ' + k.line, k]),
              );
    return pick && { pick, query };
}

const ready = (account: AccountInfo, field: FieldInfo) => {
    const provider = field.account?.find((p) => p.name === account.provider);
    return (
        !account.problem &&
        (provider ? provider.scopes.every((s) => account.scopes.includes(s)) : !!field.anyProvider)
    );
};

async function accountFor(
    ctx: ExtensionContext,
    field: FieldInfo,
    kind: string,
    run: WithDaemon,
    signIn: SignIn,
) {
    const list = () => run(({ client }) => client.Accounts());
    const accounts = await list();
    type Pick = { name: string; provider?: string };
    const options: [string, Pick][] = [];
    if (field.optional) options.push(['No account', { name: '' }]);
    for (const account of accounts) {
        if (!field.anyProvider && !field.account?.some((p) => p.name === account.provider))
            continue;
        const label = account.name + (account.address ? ' · ' + account.address : '');
        if (ready(account, field)) options.push([label, { name: account.name }]);
        else if (field.account?.some((p) => p.name === account.provider))
            options.push([
                'Update access for ' + label,
                { name: account.name, provider: account.provider },
            ]);
    }
    for (const p of field.account ?? []) {
        options.push([
            'Sign in to ' + p.title,
            { name: unused(p.name, accounts), provider: p.name },
        ]);
    }
    const pick = await choose(ctx, field.description, options);
    if (!pick) return;
    if (pick.provider) {
        await signIn(ctx, pick.name, pick.provider, kind);
        if (!(await list()).some((a) => a.name === pick.name && ready(a, field))) return;
    }
    return pick.name;
}

async function input(
    ctx: ExtensionContext,
    field: FieldInfo,
    kind: string,
    run: WithDaemon,
    signIn: SignIn,
) {
    if (field.account || field.anyProvider) return accountFor(ctx, field, kind, run, signIn);
    if (field.secret) return askSecret(ctx, field.name, field.description, field.optional);
    const title = settingLabel(field.name, kind) + ' · ' + field.description;
    if (field.input === 'flag' || field.choices) {
        const picks: [string, string][] = field.choices
            ? field.choices.map((v) => [v, v])
            : [
                  ['Yes', 'true'],
                  ['No', 'false'],
              ];
        if (field.optional) picks.unshift(['Use default', '']);
        return choose(ctx, title, picks);
    }
    return ctx.ui.input(
        title,
        field.input === 'list'
            ? 'Separate items with commas'
            : field.input === 'number'
              ? 'Enter a number'
              : undefined,
    );
}

/** The user edits a draft. Secrets stay masked, and no setup data goes to a chat or model. */
export async function configure(
    ctx: ExtensionContext,
    kind: KindInfo,
    pick: OfficialKind,
    run: WithDaemon,
    signIn: SignIn,
    query = '',
) {
    const used = await run(({ client }) => client.Connections());
    let name = unused(kind.name, used),
        instruction = '',
        alert = '',
        once = false,
        advanced = false;
    const settings: Record<string, string | number | boolean | string[]> = suggestedSettings(
        kind,
        query,
    );
    const secrets: Record<string, string> = {};

    const given = (key: string) => settings[key] !== undefined || secrets[key] !== undefined;
    for (;;) {
        const fields = setupFields(kind, settings);
        const needed = (f: FieldInfo) => settingRequired(kind.name, fields, f, given);
        const rows: [string, string | FieldInfo][] = [];
        const complete = fields.every((f) => !needed(f) || given(f.name));
        const start = kind.type === 'channel' ? 'Connect and pair' : 'Start watching';
        if (complete) rows.push([start, 'connect']);
        for (const f of fields) {
            if (!advanced && !mainSetting(kind.name, f, settings.events) && !needed(f)) continue;
            const value = f.secret ? (given(f.name) ? '••••••' : undefined) : settings[f.name];
            rows.push([
                settingLabel(f.name, kind.name) +
                    '  ·  ' +
                    (value !== undefined
                        ? (Array.isArray(value) ? value.join(', ') : String(value)).slice(0, 50)
                        : needed(f)
                          ? 'Set up'
                          : 'Optional'),
                f,
            ]);
        }
        if (kind.type === 'signal')
            rows.push([
                'When it happens  ·  ' +
                    (alert ? 'Fixed alert: ' + alert : instruction || 'Let sedge decide'),
                'instruction',
            ]);
        if (kind.type === 'signal')
            rows.push([
                'Watch  ·  ' + (once ? 'Until the first match' : 'Every time'),
                'frequency',
            ]);
        rows.push(['Name  ·  ' + name, 'name']);
        if (fields.some((f) => !mainSetting(kind.name, f, settings.events)))
            rows.push([advanced ? 'Fewer settings' : 'More settings', 'more']);
        rows.push(['Cancel', 'cancel']);
        const choice = await choose(
            ctx,
            pick.title +
                ' · ' +
                pick.line +
                '\n' +
                (complete ? 'Ready to connect.' : 'Choose a setting to complete setup.'),
            rows,
        );
        if (choice === undefined || choice === 'cancel') return;
        if (choice === 'more') {
            advanced = !advanced;
            continue;
        }
        if (choice === 'name') {
            const chosen = (await ctx.ui.input('Connection name', name))?.trim();
            if (!chosen) continue;
            if (!CONNECTOR_NAME.test(chosen)) ctx.ui.notify(NAME_HINT, 'warning');
            else if (used.some((c) => c.name === chosen))
                ctx.ui.notify('That name is already in use.', 'warning');
            else name = chosen;
            continue;
        }
        if (choice === 'frequency') {
            const frequency = await choose(ctx, 'How long should this signal stay on?', [
                ['Every time', 'always'],
                ['Stop after the first match', 'once'],
            ] as const);
            if (frequency) once = frequency === 'once';
            continue;
        }
        if (choice === 'instruction') {
            const action = await choose(ctx, 'When it happens', [
                ['Ask sedge to decide or follow an instruction', 'ask'],
                ['Send a fixed alert without a model', 'alert'],
            ] as const);
            if (!action) continue;
            if (action === 'alert') {
                const text = await ctx.ui.input(
                    'Send this exact message to Inbox and your usual channel, if connected',
                    alert || 'Time to check for updates',
                );
                if (text === undefined) continue;
                if (!text.trim()) ctx.ui.notify('Enter a message for the alert.', 'warning');
                else alert = text.trim();
            } else {
                const text = await ctx.ui.input(
                    'What should sedge do?',
                    instruction || pick.example,
                );
                if (text !== undefined) {
                    instruction = text.trim();
                    alert = '';
                }
            }
            continue;
        }
        if (choice === 'connect') {
            const connected = await run(({ client }) =>
                client
                    .Connect({
                        name,
                        kind: kind.name,
                        settings: Object.fromEntries(
                            Object.entries(settings).filter(([key]) =>
                                fields.some((f) => f.name === key),
                            ),
                        ),
                        secrets,
                        instruction: alert ? null : instruction || null,
                        ...(once ? { once: true } : {}),
                        ...(alert ? { reaction: { send: alert } } : {}),
                    })
                    .pipe(Effect.result),
            );
            if (connected._tag === 'Failure') {
                ctx.ui.notify(connected.failure.message, 'error');
                continue;
            }
            ctx.ui.notify(
                connected.success.invite
                    ? 'Finish pairing privately.\n' + connected.success.invite
                    : name +
                          ' saved. Run sedge doctor to check the connection or sedge events ' +
                          name +
                          ' to see what it receives.',
                'info',
            );
            return;
        }
        if (typeof choice === 'string') continue;
        const value = await input(ctx, choice, kind.name, run, signIn);
        if (value === undefined) continue;
        try {
            const result = connectorValue(choice, value, kind.name);
            if (result === undefined) {
                delete settings[choice.name];
                delete secrets[choice.name];
                continue;
            }
            const other = alternateSetting(kind.name, fields, choice.name);
            if (other) {
                delete settings[other];
                delete secrets[other];
            }
            if (choice.secret) secrets[choice.name] = String(result);
            else settings[choice.name] = result;
        } catch (e) {
            ctx.ui.notify((e as Error).message, 'warning');
        }
    }
}

export function registerConnectors(pi: ExtensionAPI, run: WithDaemon, signIn: SignIn) {
    pi.registerCommand('connectors', {
        description: 'Find and set up channels and signals. Try /connectors rain',
        // pi would replace a query such as “team chat” with its first hit on Enter.
        // Keep the search text and let browse offer all the matches.
        async handler(args, ctx) {
            if (!ctx.hasUI) return;
            try {
                const selected = await browse(ctx, args.trim());
                if (!selected) return;
                const { pick, query } = selected;
                if (pick.name === 'imessage' && process.platform !== 'darwin')
                    return ctx.ui.notify(
                        'iMessage requires a Mac. Try /connectors for more options.',
                        'info',
                    );
                const spec = packageSpec(pick.name);
                const load = async () =>
                    (await run(({ client }) => client.Kinds())).find(
                        (k) => k.name === pick.name && k.type === pick.type && k.origin === spec,
                    );
                let kind = await load();
                if (!kind) {
                    const related = OFFICIAL_KINDS.filter((k) => k.package === pick.package);
                    if (
                        !(await ctx.ui.confirm(
                            'Install ' + pick.title + '?',
                            pick.line +
                                '\n' +
                                spec +
                                ' includes ' +
                                related.length +
                                ' connector' +
                                (related.length === 1 ? '' : 's') +
                                '. You choose which to turn on.',
                        ))
                    )
                        return;
                    const label = 'Installing ' + pick.title + '…';
                    ctx.ui.setStatus('sedge-connector', label);
                    try {
                        const result = await runWithProgress(
                            selfCommand('install', spec),
                            label,
                            undefined,
                        );
                        if (result.code !== 0)
                            throw new Error(
                                'Could not install ' +
                                    pick.title +
                                    '. Check the network and try again.',
                            );
                        kind = await load();
                    } finally {
                        ctx.ui.setStatus('sedge-connector', undefined);
                    }
                }
                if (!kind)
                    throw new Error(
                        pick.title + ' was not found in ' + spec + '. Check for an update.',
                    );
                await configure(ctx, kind, pick, run, signIn, query);
            } catch (error) {
                ctx.ui.notify(error instanceof Error ? error.message : String(error), 'error');
            }
        },
    });
}
