// MCP servers as cards: each one's state as `pi mcp list` reports it after connecting ("Connected,
// 3 tools" or why it couldn't), what it runs or where it lives, its tools, and whether what it
// returns counts as outside content (someone else wrote it, so runs that read it get sedge's
// stricter rules). The daemon doesn't take that per server yet: the tag is kept by the app and
// shown, and the report says what the daemon would need. Adding a server is `pi mcp add`.
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from '../glyphs';
import { sh } from '../projects';
import { prefs, setPref, words } from '../prefs';
import { C, R, S, SEDGE, SEDGE_DIM, T, z } from '../theme';
import { Button, Muted, tip } from '../ui';
import { config } from '../config';
import { Keys } from '../rewind';

export type McpServer = {
    name: string;
    state: 'connected' | 'failed' | 'disabled' | 'unknown';
    tools: number;
    toolNames: string[];
    exposure: string;
    scope: string;
    target: string;
    error: string | null;
};

/** `pi mcp list`'s report, one block per server. */
export function parseMcpList(text: string): McpServer[] {
    const out: McpServer[] = [];
    for (const line of text.split('\n')) {
        const head =
            /^(\S[^:]*):\s+(connected|failed|disabled|not connected|[a-z ]+?)(?:,\s+(\d+)\s+tools?)?\s*(?:\(([^)]*)\))?\s*$/.exec(
                line,
            );
        if (head && !line.startsWith(' ')) {
            const [exposure = '', scope = ''] = (head[4] ?? '').split(',').map((s) => s.trim());
            out.push({
                name: head[1]!,
                state:
                    head[2] === 'connected'
                        ? 'connected'
                        : head[2] === 'failed'
                          ? 'failed'
                          : head[2] === 'disabled'
                            ? 'disabled'
                            : 'unknown',
                tools: Number(head[3] ?? 0),
                toolNames: [],
                exposure,
                scope,
                target: '',
                error: null,
            });
            continue;
        }
        const s = out.at(-1);
        const body = line.trim();
        if (!s || !body) continue;
        if (body.startsWith('tools:'))
            s.toolNames = body
                .slice(6)
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean);
        else if (!s.target) s.target = body;
        else s.error = s.error ? `${s.error} ${body}` : body;
    }
    return out;
}

export const mcpList = signal<McpServer[]>([]);
export const mcpChecking = signal(false);
const outside = (name: string) => prefs().mcpOutside?.[name] ?? true;
const setOutside = (name: string, on: boolean) =>
    setPref('mcpOutside', { ...prefs().mcpOutside, [name]: on });

/** Words for why a server isn't connected. */
function why(s: McpServer) {
    const e = s.error ?? '';
    if (/ECONNREFUSED|Unable to connect/i.test(e)) return 'Nothing answered at that address.';
    if (/connection closed/i.test(e)) return 'The command started and quit straight away.';
    if (/401|unauthori[sz]ed|sign in|login/i.test(e)) return 'It needs you to sign in.';
    if (/ENOENT|not found/i.test(e)) return "That command isn't installed.";
    return e || "It didn't connect.";
}

export function McpCard(props: { s: () => McpServer; onRemove: () => void; busy: () => boolean }) {
    const s = props.s;
    const remote = () => /^https?:\/\//.test(s().target);
    const signIn = () => {
        // pi signs in to an MCP server in a terminal (`pi mcp login`); Terminal on macOS for now.
        const env = Object.entries(config.env)
            .map(([k, v]) => `${k}='${v}'`)
            .join(' ');
        const cmd = `${env} '${config.sedge.command}' ${config.sedge.prefix.map((p) => `'${p}'`).join(' ')} pi mcp login ${s().name}`;
        if (config.os === 'macos')
            void sh([
                'osascript',
                '-e',
                `tell application "Terminal" to do script "${cmd.replace(/"/g, '\\"')}"`,
                '-e',
                'tell application "Terminal" to activate',
            ]);
    };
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
                                borderRadius: z(4),
                                backgroundColor:
                                    s().state === 'connected'
                                        ? SEDGE
                                        : s().state === 'disabled'
                                          ? C().fg3
                                          : '#e5534b',
                            }}
                        />
                        <Text
                            style={{
                                fontSize: T.meta,
                                color: s().state === 'connected' ? C().fg2 : '#e5534b',
                                numberOfLines: 1,
                                textOverflow: 'ellipsis',
                                flexShrink: 1,
                            }}
                        >
                            {s().state === 'connected'
                                ? `Connected, ${s().tools} tool${s().tools === 1 ? '' : 's'}`
                                : s().state === 'disabled'
                                  ? 'Turned off'
                                  : `Not connected: ${why(s())}`}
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
                            borderRadius: z(11),
                            borderWidth: 1,
                            borderColor: outside(s().name)
                                ? 'rgba(210,153,34,0.5)'
                                : 'rgba(63,185,80,0.45)',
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
                                    borderRadius: z(10),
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
            <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, marginTop: S.xs }}
            >
                <Text
                    style={{ flex: 1, fontSize: z(11), color: C().fg3 }}
                >{`${s().scope === 'global' ? 'All agents' : s().scope || 'All agents'} · tools reached ${s().exposure === 'direct' ? 'directly' : s().exposure === 'deferred' ? 'by search' : 'from scripts'}`}</Text>
                <If when={remote() && s().state !== 'connected'}>
                    <Button label="Sign in" onPress={signIn} />
                </If>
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
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                paddingTop: z(70),
                backgroundColor: 'rgba(0,0,0,0.3)',
            }}
        >
            <Keys bindings={{ escape: props.onClose }} />
            <View
                style={{
                    width: z(520),
                    borderRadius: z(14),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    padding: S.xl,
                    gap: S.sm,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                }}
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
                        borderRadius: R.sm + 1,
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
                                borderRadius: R.sm - 1,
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
                        kind() === 'command'
                            ? 'uvx some-mcp-server --flag'
                            : 'https://example.com/mcp'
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
                        Servers that sign in with an account: add it, then press Sign in on its
                        card.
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
                            borderRadius: z(13),
                            backgroundColor: SEDGE_DIM,
                            borderWidth: 1,
                            borderColor: 'rgba(63,185,80,0.4)',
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
                            borderRadius: z(4),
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
                            Someone else wrote it (web pages, mail, tickets), so runs that read it
                            ask before writing or running commands.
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
            </View>
        </View>
    );
}
