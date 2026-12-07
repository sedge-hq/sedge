// MCP servers as cards: each one's state as `pi mcp list` reports it after connecting ("Connected,
// 3 tools" or why it couldn't), what it runs or where it lives, its tools, and whether what it
// returns counts as outside content (someone else wrote it, so runs that read it get sedge's
// stricter rules). The daemon doesn't take that per server yet: the tag is kept by the app and
// shown, and the report says what the daemon would need. Adding a server is `pi mcp add`.
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from '../glyphs';
import { prefs, setPref, words } from '../prefs';
import { Popup } from '../popup';
import { whyNot } from '../mcp-words';
import { C, R, S, SEDGE, SEDGE_DIM, T, z, DANGER, DANGER_DIM, SEDGE_EDGE, WARN } from '../theme';
import { daemon, failure } from '../store';
import { sedgeRun } from '../run';
import { showToast } from '../chatmeta';
import { startChat } from './chat';
import { Button, Muted, tip } from '../ui';

export { parseMcpList, type McpServer } from '../mcp-words';
import type { McpServer } from '../mcp-words';

export const mcpList = signal<McpServer[]>([]);
export const mcpChecking = signal(false);
const outside = (name: string) => prefs().mcpOutside?.[name] ?? true;
const setOutside = (name: string, on: boolean) =>
    setPref('mcpOutside', { ...prefs().mcpOutside, [name]: on });

/** Servers being signed in to (the browser is open for them), and why one's sign-in failed. */
const signingIn = signal<Record<string, boolean>>({});
const signInProblems = signal<Record<string, string>>({});
/** The server whose settings are open in Edit. */
const editing = signal<string | null>(null);

/** What pi said went wrong, without its own preamble: the last line it wrote. */
const lastWords = (text: string) =>
    (text.trim().split('\n').at(-1) ?? '')
        .replace(/^Sign-in to MCP server "[^"]*" failed:\s*/, '')
        .trim();

/**
 * Signs in to a server in the browser, from the app: the daemon gets its entry ready (a server
 * that takes only Client ID Metadata Documents, as ElevenLabs does, is set to use one), then
 * `pi mcp login` opens the browser and waits for it. The daemon picks the sign-in up by itself.
 */
async function signIn(name: string, onChanged: () => void) {
    signingIn.set({ ...signingIn(), [name]: true });
    signInProblems.set({ ...signInProblems(), [name]: '' });
    await daemon.call('PrepareMcpSignIn', { name }).catch(() => undefined);
    const result = await sedgeRun(['pi', 'mcp', 'login', name], 300_000).catch((e: unknown) => ({
        code: 1,
        stdout: '',
        stderr: e instanceof Error ? e.message : String(e),
    }));
    signingIn.set({ ...signingIn(), [name]: false });
    if (result.code === 0) {
        showToast(`Signed in to ${name}.`);
        onChanged();
    } else
        signInProblems.set({
            ...signInProblems(),
            [name]:
                lastWords(result.stderr) ||
                lastWords(result.stdout) ||
                "The sign-in didn't finish.",
        });
}

/** Asks sedge, in a new chat, to work out why a server won't sign in or connect, and fix it. */
const askToFix = (s: McpServer, problem: string) =>
    startChat(
        `My MCP server "${s.name}" (${s.target}) won't ${s.state === 'sign-in' ? 'sign in' : 'connect'}: ${problem}\n\nFind out why and fix its entry in mcp.json if that's what it takes, then tell me what to do next.`,
    );

export function McpCard(props: {
    s: () => McpServer;
    onRemove: () => void;
    busy: () => boolean;
    /** Read the servers again: one signed in, or was edited. */
    onChanged: () => void;
}) {
    const s = props.s;
    const remote = () => /^https?:\/\//.test(s().target);
    const problem = () => signInProblems()[s().name] ?? '';
    return (
        <View
            style={{
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
                backgroundColor: C().raised,
                padding: S.lg,
                gap: S.sm,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View
                    style={{
                        width: z(34),
                        height: z(34),
                        borderRadius: R.sm,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: C().sunken,
                        flexShrink: 0,
                    }}
                >
                    <Icon name={remote() ? 'signal' : 'terminal'} size={16} color={C().fg2} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                    <Text style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}>
                        {s().name}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.xs + 2 }}>
                        <View
                            style={{
                                width: z(7),
                                height: z(7),
                                borderRadius: R.round(z(7)),
                                backgroundColor:
                                    s().state === 'connected'
                                        ? SEDGE
                                        : s().state === 'disabled'
                                          ? C().fg3
                                          : s().state === 'sign-in'
                                            ? WARN
                                            : DANGER,
                            }}
                        />
                        <Text
                            style={{
                                fontSize: T.meta,
                                color:
                                    s().state === 'connected'
                                        ? C().fg2
                                        : s().state === 'sign-in'
                                          ? WARN
                                          : DANGER,
                                numberOfLines: 1,
                                textOverflow: 'ellipsis',
                                flexShrink: 1,
                            }}
                        >
                            {s().state === 'connected'
                                ? `Connected, ${s().tools} tool${s().tools === 1 ? '' : 's'}`
                                : s().state === 'disabled'
                                  ? 'Turned off'
                                  : s().state === 'sign-in'
                                    ? 'Needs you to sign in'
                                    : `Not connected: ${whyNot(s().error ?? '')}`}
                        </Text>
                    </View>
                </View>
                <View
                    tooltip={tip(
                        outside(s().name)
                            ? 'Runs that use its tools get the stricter rules for outside content: writes, the shell and other tools ask first.'
                            : 'What it returns is treated like your own messages.',
                    )}
                >
                    <View
                        role="button"
                        onPress={() => setOutside(s().name, !outside(s().name))}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: z(4),
                            height: z(22),
                            paddingHorizontal: S.sm,
                            borderRadius: R.round(z(22)),
                            borderWidth: 1,
                            borderColor: outside(s().name) ? 'rgba(210,153,34,0.5)' : SEDGE_EDGE,
                            backgroundColor: outside(s().name)
                                ? 'rgba(210,153,34,0.12)'
                                : SEDGE_DIM,
                        }}
                    >
                        <Icon
                            name="shield"
                            size={11}
                            color={outside(s().name) ? '#d29922' : SEDGE}
                        />
                        <Text
                            style={{
                                fontSize: z(11),
                                color: outside(s().name) ? '#d29922' : SEDGE,
                            }}
                        >
                            {outside(s().name) ? 'Outside content' : 'Trusted'}
                        </Text>
                    </View>
                </View>
            </View>
            <Text
                style={{
                    fontSize: T.meta,
                    fontFamily: 'monospace',
                    color: C().fg3,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                    userSelect: 'text',
                }}
            >
                {s().target}
            </Text>
            <If when={s().toolNames.length > 0}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.xs }}>
                    <Each of={s().toolNames.slice(0, 8)}>
                        {(t) => (
                            <View
                                style={{
                                    paddingHorizontal: S.sm,
                                    height: z(20),
                                    justifyContent: 'center',
                                    borderRadius: R.round(z(20)),
                                    backgroundColor: C().sunken,
                                }}
                            >
                                <Text
                                    style={{
                                        fontSize: z(11),
                                        fontFamily: 'monospace',
                                        color: C().fg2,
                                    }}
                                >
                                    {t()}
                                </Text>
                            </View>
                        )}
                    </Each>
                    <If when={s().toolNames.length > 8}>
                        <Text
                            style={{ fontSize: z(11), color: C().fg3 }}
                        >{`+${s().toolNames.length - 8} more`}</Text>
                    </If>
                </View>
            </If>
            <If when={problem() || (s().state === 'failed' && s().error)}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        padding: S.sm,
                        borderRadius: R.sm,
                        backgroundColor: DANGER_DIM,
                    }}
                >
                    <Text style={{ flex: 1, fontSize: T.meta, color: DANGER }}>
                        {problem()
                            ? `Couldn't sign in: ${problem()}`
                            : `Couldn't connect: ${s().error}`}
                    </Text>
                    <Button
                        label="Ask sedge to fix"
                        onPress={() => askToFix(s(), problem() || s().error || '')}
                    />
                </View>
            </If>
            <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, marginTop: S.xs }}
            >
                <Text
                    style={{ flex: 1, fontSize: z(11), color: C().fg3 }}
                >{`${s().scope === 'global' ? 'All agents' : s().scope || 'All agents'} · tools reached ${s().exposure === 'direct' ? 'directly' : s().exposure === 'deferred' ? 'by search' : 'from scripts'}`}</Text>
                <If when={signingIn()[s().name]}>
                    <Muted>Finish signing in in your browser</Muted>
                </If>
                <If when={remote() && s().state !== 'connected'}>
                    <Button
                        label={signingIn()[s().name] ? 'Signing in' : 'Sign in'}
                        disabled={signingIn()[s().name]}
                        onPress={() => void signIn(s().name, props.onChanged)}
                    />
                </If>
                <Button label="Edit" onPress={() => editing.set(s().name)} />
                <Button
                    label="Remove"
                    tone="danger"
                    disabled={props.busy()}
                    onPress={props.onRemove}
                />
            </View>
        </View>
    );
}

/** Adding a server: a local command or a remote address, its name, and who may use it. */
export function AddServerSheet(props: {
    onClose: () => void;
    onAdd: (args: string[], name: string, outside: boolean) => void;
    busy: () => boolean;
}) {
    const kind = signal<'command' | 'url'>('command');
    const name = signal('');
    const target = signal('');
    const token = signal('');
    const isOutside = signal(true);
    const field = {
        fontSize: T.ui,
        paddingHorizontal: S.sm + 2,
        height: z(32),
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        color: C().fg,
        backgroundColor: C().sunken,
        placeholderColor: C().fg3,
    } as const;
    const label = (t: string) => (
        <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg2, marginTop: S.xs }}>
            {t}
        </Text>
    );
    const ok = () =>
        /^[\w-]+$/.test(name().trim()) &&
        target().trim() &&
        (kind() === 'command' || /^https?:\/\//.test(target().trim()));
    return (
        <Popup
            label="Add an MCP server"
            onClose={() => props.onClose()}
            width={520}
            top={70}
            backdropCloses={false}
            style={{ padding: S.xl, gap: S.sm }}
        >
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                Add an MCP server
            </Text>
            <Muted>
                An MCP server gives sedge more tools: your files, a database, a service's API.
            </Muted>
            {label('Kind')}
            <View
                style={{
                    flexDirection: 'row',
                    padding: z(2),
                    borderRadius: R.sm,
                    backgroundColor: C().sunken,
                    borderWidth: 1,
                    borderColor: C().border,
                    alignSelf: 'flex-start',
                }}
            >
                {(
                    [
                        ['command', `Runs on ${words.computer}`],
                        ['url', 'Remote address'],
                    ] as const
                ).map(([v, l]) => (
                    <View
                        role="button"
                        onPress={() => kind.set(v)}
                        style={{
                            paddingHorizontal: S.md,
                            height: z(26),
                            justifyContent: 'center',
                            borderRadius: R.xs,
                            backgroundColor: kind() === v ? C().raised : 'transparent',
                        }}
                    >
                        <Text
                            style={{
                                fontSize: T.meta,
                                color: kind() === v ? C().fg : C().fg2,
                                fontWeight: kind() === v ? '600' : '400',
                            }}
                        >
                            {l}
                        </Text>
                    </View>
                ))}
            </View>
            {label(kind() === 'command' ? 'Command' : 'Address')}
            <Input
                value={target()}
                onChange={({ value }) => target.set(value)}
                placeholder={
                    kind() === 'command' ? 'uvx some-mcp-server --flag' : 'https://example.com/mcp'
                }
                style={field}
            />
            <If when={kind() === 'url'}>
                {label('Token (optional)')}
                <Input
                    value={token()}
                    onChange={({ value }) => token.set(value)}
                    placeholder="Name of an environment variable that holds it, e.g. DOCS_TOKEN"
                    style={field}
                />
                <Muted>
                    Servers that sign in with an account: add it, then press Sign in on its card.
                </Muted>
            </If>
            {label('Name')}
            <Input
                value={name()}
                onChange={({ value }) => name.set(value.replace(/\s+/g, '-'))}
                placeholder="docs"
                style={field}
            />
            {label('Who can use it')}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <View
                    style={{
                        paddingHorizontal: S.sm + 2,
                        height: z(26),
                        justifyContent: 'center',
                        borderRadius: R.round(z(26)),
                        backgroundColor: SEDGE_DIM,
                        borderWidth: 1,
                        borderColor: SEDGE_EDGE,
                    }}
                >
                    <Text style={{ fontSize: T.meta, color: SEDGE }}>All agents</Text>
                </View>
                <Muted>One agent only needs a setting sedge doesn't have yet.</Muted>
            </View>
            <View
                role="switch"
                onPress={() => isOutside.set(!isOutside())}
                style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: S.sm,
                    marginTop: S.sm,
                }}
            >
                <View
                    style={{
                        width: z(16),
                        height: z(16),
                        borderRadius: R.xs,
                        marginTop: z(1),
                        borderWidth: 1,
                        borderColor: isOutside() ? SEDGE : C().fg3,
                        backgroundColor: isOutside() ? SEDGE : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <If when={isOutside()}>
                        <Icon name="check" size={11} color={C().onAccent} />
                    </If>
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: T.ui, color: C().fg }}>
                        What it returns is outside content
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        Someone else wrote it (web pages, mail, tickets), so runs that read it ask
                        before writing or running commands.
                    </Text>
                </View>
            </View>
            <View
                style={{
                    flexDirection: 'row',
                    gap: S.sm,
                    justifyContent: 'flex-end',
                    marginTop: S.md,
                }}
            >
                <Button label="Cancel" onPress={props.onClose} />
                <Button
                    label={props.busy() ? 'Adding…' : 'Add server'}
                    tone="primary"
                    disabled={!ok() || props.busy()}
                    onPress={() => {
                        const t = target().trim();
                        const args =
                            kind() === 'url'
                                ? [
                                      'pi',
                                      'mcp',
                                      'add',
                                      name().trim(),
                                      '--url',
                                      t,
                                      ...(token().trim()
                                          ? ['--bearer-token-env-var', token().trim()]
                                          : []),
                                  ]
                                : ['pi', 'mcp', 'add', name().trim(), '--', ...t.split(/\s+/)];
                        setOutside(name().trim(), isOutside());
                        props.onAdd(args, name().trim(), isOutside());
                    }}
                />
            </View>
        </Popup>
    );
}

/**
 * Edit: a server's entry in mcp.json, as JSON, to change anything it takes (its address or
 * command, env, headers, how it signs in); its secrets stay in the keychain, named as before.
 */
export function EditServerSheet(props: { onChanged: () => void }) {
    const text = signal('');
    const problem = signal('');
    const saving = signal(false);
    const name = () => editing()!;
    void daemon
        .call<{ servers: Record<string, unknown> }>('McpConfig')
        .then((c) => text.set(JSON.stringify(c.servers[name()] ?? {}, null, 2)))
        .catch((e: unknown) => problem.set(failure(e)));
    const save = async () => {
        let server: unknown;
        try {
            server = JSON.parse(text());
        } catch {
            return problem.set("That isn't JSON: check the commas and quotes.");
        }
        saving.set(true);
        try {
            const status = await daemon.call<string>('SaveMcpServer', { name: name(), server });
            showToast(`Saved ${name()}: ${status}.`);
            editing.set(null);
            props.onChanged();
        } catch (e) {
            problem.set(failure(e));
        } finally {
            saving.set(false);
        }
    };
    return (
        <Popup
            label={`Edit ${name()}`}
            onClose={() => editing.set(null)}
            width={560}
            top={70}
            backdropCloses={false}
            style={{ padding: S.xl, gap: S.sm }}
        >
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                {`Edit ${name()}`}
            </Text>
            <Muted>
                Its entry in mcp.json: a "url" for a remote server (with "headers" or "oauth"), or a
                "command" with "args" and "env" for one that runs here. Values can name environment
                variables, as ${'{'}TOKEN{'}'}.
            </Muted>
            <Input
                multiline
                value={text()}
                onChange={({ value }) => (text.set(value), problem.set(''))}
                style={{
                    fontSize: T.meta,
                    fontFamily: 'monospace',
                    height: z(220),
                    paddingHorizontal: S.sm,
                    paddingVertical: S.sm,
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    color: C().fg,
                    backgroundColor: C().sunken,
                }}
            />
            <If when={problem()}>
                <Text style={{ fontSize: T.meta, color: DANGER }}>{problem()}</Text>
            </If>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <Button
                    label="Ask sedge to change it"
                    onPress={() => (
                        editing.set(null),
                        startChat(`Change my MCP server "${name()}" in mcp.json: `)
                    )}
                />
                <View style={{ flex: 1 }} />
                <Button label="Cancel" onPress={() => editing.set(null)} />
                <Button
                    label={saving() ? 'Saving' : 'Save'}
                    tone="primary"
                    disabled={saving()}
                    onPress={() => void save()}
                />
            </View>
        </Popup>
    );
}

export { editing as editingMcp };
