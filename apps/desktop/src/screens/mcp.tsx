// The state of each server, what it runs or where it lives, and what it can do.
// The daemon installs packaged servers. Agent settings control server access.
import { computed, Scroll, signal, Text, View, windowSize } from 'nsh';
import { Button as Press, Input } from 'nsh/base';
import { MCP_NAME, type McpServerSpec } from '../../../../packages/core/src/mcp-spec';
import { Working } from '../sprout';
import { Icon } from '../glyphs';
import { Popup } from '../popup';
import { serverArguments, serverPackage, serverSource, serverStatus } from '../mcp-words';
import { C, R, S, SEDGE, T, z, DANGER, DANGER_DIM, WARN } from '../theme';
import { daemon, failure } from '../store';
import { sedgeRun } from '../run';
import { showToast } from '../chatmeta';
import { startChat } from './chat';
import { Button, focusRing, Muted } from '../ui';

export { parseMcpList, type McpServer } from '../mcp-words';
import type { McpServer } from '../mcp-words';

export const mcpList = signal<McpServer[]>([]);
export const mcpChecking = signal(false);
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
    const confirming = signal(false);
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
                            {serverStatus(s())}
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
                {serverSource(s().target)}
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
                <Text style={{ flex: 1, fontSize: z(11), color: C().fg3 }}>
                    {s().scope === 'project'
                        ? 'This project'
                        : 'Manage which agents can use this server in Agents.'}
                </Text>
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
                <If when={!confirming()}>
                    <Button
                        label="Edit"
                        disabled={props.busy()}
                        onPress={() => editing.set(s().name)}
                    />
                    <Button
                        label="Remove"
                        tone="danger"
                        disabled={props.busy()}
                        onPress={() => confirming.set(true)}
                    />
                </If>
            </View>
            <If when={confirming()}>
                <View
                    style={{
                        backgroundColor: C().sunken,
                        borderRadius: R.md,
                        padding: S.md,
                        gap: S.sm,
                    }}
                >
                    <Text style={{ fontSize: T.ui, color: C().fg }}>
                        {'Remove ' +
                            s().name +
                            '? Workflows and agents that use it may stop working.'}
                    </Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                        <Button
                            label="Cancel"
                            disabled={props.busy()}
                            onPress={() => confirming.set(false)}
                        />
                        <Button
                            label="Remove server"
                            tone="danger"
                            disabled={props.busy()}
                            onPress={() => {
                                confirming.set(false);
                                props.onRemove();
                            }}
                        />
                    </View>
                </View>
            </If>
        </View>
    );
}

/** The daemon knows how to install packages. Keep pi's command-line options for the
 * other two kinds, including a bearer token from an environment variable. */
export function AddServerSheet(props: {
    onClose: () => void;
    onAdd: (args: string[], name: string) => void;
    onPackage: (name: string, server: McpServerSpec) => void;
    busy: () => boolean;
}) {
    const types = [
        ['package', 'Package'],
        ['url', 'Web address'],
        ['command', 'Command'],
    ] as const;
    const kind = signal<(typeof types)[number][0]>('package');
    const name = signal('');
    const target = signal('');
    const token = signal('');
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
        <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg, marginTop: S.xs }}>
            {t}
        </Text>
    );
    const spec = computed(() => (kind() === 'package' ? serverPackage(target()) : undefined));
    const suggested = () =>
        spec()
            ?.package?.split('/')
            .pop()
            ?.split('@')[0]
            ?.replace(/^server-/, '')
            ?.slice(0, 48) ?? '';
    const id = () => name().trim() || suggested();
    const duplicate = () => mcpList().some((s) => s.name === id());
    const error = () => {
        if (!target().trim()) return '';
        if (kind() === 'package' && !spec())
            return 'Use a package name, optionally followed by arguments. Check that every quote is paired.';
        if (kind() === 'url' && !/^https?:\/\/[^\s]+$/i.test(target().trim()))
            return 'Enter a web address beginning with https:// or http://.';
        if (kind() === 'command' && !serverArguments(target())?.[0])
            return 'Check the command and its quotes.';
        if (id() && !MCP_NAME.test(id()))
            return 'Choose a short name using letters, numbers, dashes or underscores.';
        if (duplicate())
            return 'A server already uses this name. Choose another or edit the existing one.';
        return '';
    };
    const submit = () => {
        if (props.busy() || error() || !id() || !target().trim()) return;
        const pkg = spec();
        if (pkg) return props.onPackage(id(), pkg);
        const args =
            kind() === 'url'
                ? [
                      '--url',
                      target().trim(),
                      ...(token().trim() ? ['--bearer-token-env-var', token().trim()] : []),
                  ]
                : ['--', ...(serverArguments(target()) ?? [])];
        props.onAdd(['pi', 'mcp', 'add', id(), ...args], id());
    };
    const title = () =>
        ({
            package: 'Package name and any arguments',
            url: 'Web address',
            command: 'Command and arguments',
        })[kind()];
    const help = () =>
        ({
            package:
                'Paste a package name or its npx command. Sedge runs it here without Node or npm. Only add packages you trust.',
            url: 'For a server that uses an account, add it here and then choose Sign in on its card.',
            command: 'The program must already be installed. Put quotes around paths with spaces.',
        })[kind()];
    return (
        <Popup
            label="Add an MCP server"
            onClose={props.onClose}
            width={510}
            top={48}
            bottom={24}
            backdropCloses={false}
            style={{ padding: S.lg, gap: S.md }}
        >
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                Add an MCP server
            </Text>
            <Scroll style={{ maxHeight: Math.max(z(115), windowSize().height - z(204)) }}>
                <View style={{ gap: S.sm, padding: S.xs }}>
                    <View style={{ flexDirection: 'row', gap: S.xs, flexWrap: 'wrap' }}>
                        {types.map(([value, text]) => (
                            <Press
                                onPress={() => {
                                    if (kind() === value) return;
                                    kind.set(value);
                                    target.set('');
                                }}
                                accessibilityLabel={text}
                                accessibilityState={{ selected: kind() === value }}
                                focusVisibleStyle={focusRing()}
                                disabled={props.busy()}
                                style={{
                                    paddingHorizontal: S.md,
                                    height: z(28),
                                    justifyContent: 'center',
                                    borderRadius: R.sm,
                                    backgroundColor: kind() === value ? C().selected : C().sunken,
                                }}
                            >
                                <Text
                                    style={{
                                        fontSize: T.ui,
                                        fontWeight: kind() === value ? '600' : '400',
                                        color: kind() === value ? C().fg : C().fg2,
                                    }}
                                >
                                    {text}
                                </Text>
                            </Press>
                        ))}
                    </View>
                    {label(title())}
                    <Input
                        accessibilityLabel={title()}
                        value={target()}
                        onChange={({ value }) => {
                            if (
                                kind() === 'command' &&
                                /^(?:npx|bunx|bun x)\s/.test(value.trim()) &&
                                serverPackage(value)
                            )
                                kind.set('package');
                            target.set(value);
                        }}
                        placeholder={
                            kind() === 'package'
                                ? '@publisher/server-name'
                                : kind() === 'url'
                                  ? 'https://example.com/mcp'
                                  : 'my-server --flag'
                        }
                        style={field}
                    />
                    <Muted>{help()}</Muted>
                    <If when={kind() === 'url'}>
                        {label('Token variable (optional)')}
                        <Input
                            accessibilityLabel="Token variable"
                            value={token()}
                            onChange={({ value }) => token.set(value)}
                            placeholder="Variable name, e.g. DOCS_TOKEN"
                            style={field}
                        />
                    </If>
                    {label('Server name')}
                    <Input
                        accessibilityLabel="Server name"
                        value={name()}
                        onChange={({ value }) => name.set(value.replace(/\s+/g, '-'))}
                        placeholder={suggested() || 'e.g. notes'}
                        style={field}
                    />
                    <If when={!!error()}>
                        <Text style={{ fontSize: T.ui, color: DANGER }}>{error()}</Text>
                    </If>
                    <Muted>Choose which servers each agent can use in Agents.</Muted>
                </View>
            </Scroll>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    justifyContent: 'flex-end',
                    flexWrap: 'wrap',
                }}
            >
                <If when={props.busy()}>
                    <Working
                        label={kind() === 'package' ? 'Setting up the package…' : 'Connecting…'}
                    />
                </If>
                <Button label={props.busy() ? 'Close' : 'Cancel'} onPress={props.onClose} />
                <Button
                    label={kind() === 'package' ? 'Install and connect' : 'Add server'}
                    tone="primary"
                    disabled={!id() || !!error() || !target().trim() || props.busy()}
                    onPress={submit}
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
