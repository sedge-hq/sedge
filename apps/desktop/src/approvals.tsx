// Tool calls the daemon holds for your answer (the Approvals and Decide requests): one card each,
// with what the call would do, who asked, an "outside content" tag when a signal or a web page
// woke the run, and Approve and Deny. Setting something up (an agent, a package, a signal) shows
// what it would be, and hidden fields for the secrets it needs: they go to the daemon with the
// approval and never to the agent. Activity lists them all; a conversation shows its own.
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { clock, relative } from './chats';
import { Icon } from './glyphs';
import { answerable, approvalError, decide, deciding, threadLabel, type Approval } from './store';
import { C, R, S, T, z, DANGER, DANGER_DIM } from './theme';
import { Button } from './ui';

const WAITING = '#d29922';

export function ApprovalCard(props: { approval: () => Approval; showAgent?: boolean }) {
    const a = props.approval;
    const busy = () => deciding() === a().id;
    /** Something to set up: it has a title of its own, and its detail isn't the call's. */
    const setup = () => !!a().detail && !a().detail!.startsWith(a().tool);
    const typed = signal<Record<string, string>>({});
    const ready = () =>
        (a().needs ?? []).every((need) => need.optional || !!typed()[need.name]?.trim());
    const approve = () => {
        const secrets = Object.fromEntries(Object.entries(typed()).filter(([, v]) => v.trim()));
        void decide(a().id, true, secrets);
    };
    return (
        <View
            style={{
                borderWidth: 1,
                borderColor: 'rgba(210,153,34,0.45)',
                borderRadius: R.md,
                backgroundColor: C().raised,
                padding: S.md,
                gap: S.sm,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <Icon name="terminal" size={14} color={WAITING} />
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {`${props.showAgent ? `${threadLabel(a().thread)} wants` : 'Wants'} to ${
                        setup()
                            ? a().summary.replace(/^./, (c) => c.toLowerCase())
                            : `use ${a().tool}`
                    }`}
                </Text>
                <If when={a().untrusted}>
                    <View
                        accessibilityLabel="Asked by a run woken by outside content"
                        style={{
                            paddingHorizontal: z(6),
                            paddingVertical: z(1),
                            borderRadius: R.sm,
                            backgroundColor: DANGER_DIM,
                        }}
                    >
                        <Text style={{ fontSize: T.meta, color: DANGER }}>outside content</Text>
                    </View>
                </If>
                <View style={{ flex: 1 }} />
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                    {`#${a().id} · ${relative(a().createdAt, clock())}`}
                </Text>
            </View>
            <Text
                style={{
                    fontSize: z(12),
                    fontFamily: 'monospace',
                    color: C().fg,
                    userSelect: 'text',
                }}
            >
                {a().detail ?? a().summary}
            </Text>
            <Each of={a().needs ?? []} key={(need) => need.name}>
                {(need) => (
                    <View style={{ gap: z(4) }}>
                        <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                            {`${need().name}${need().optional ? ' (optional)' : ''}: ${need().description}`}
                        </Text>
                        <Input
                            masked
                            value={typed()[need().name] ?? ''}
                            onChange={({ value }) =>
                                typed.set({ ...typed(), [need().name]: value })
                            }
                            placeholder="Kept in your keychain; no agent sees it"
                            style={{
                                fontSize: T.ui,
                                paddingHorizontal: S.sm,
                                paddingVertical: S.xs,
                                borderWidth: 1,
                                borderColor: C().border,
                                borderRadius: R.sm,
                                backgroundColor: C().sunken,
                                color: C().fg,
                                placeholderColor: C().fg3,
                            }}
                        />
                    </View>
                )}
            </Each>
            <If when={a().untrusted}>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                    A signal or a page someone else wrote woke this run: check the call does what
                    you want.
                </Text>
            </If>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
                <Button
                    label={busy() ? 'Answering…' : 'Approve'}
                    tone="primary"
                    disabled={!answerable() || !ready()}
                    onPress={approve}
                />
                <Button
                    label="Deny"
                    disabled={!answerable()}
                    onPress={() => void decide(a().id, false)}
                />
            </View>
        </View>
    );
}

/** The held calls given, oldest first, and the last answer that didn't go through. */
export function ApprovalList(props: {
    items: () => Approval[];
    showAgent?: boolean;
    empty?: string;
}) {
    return (
        <View style={{ gap: S.sm }}>
            <If when={approvalError()}>
                <Text style={{ fontSize: T.meta, color: DANGER }}>{approvalError()}</Text>
            </If>
            <If when={props.empty && props.items().length === 0}>
                <Text style={{ fontSize: T.ui, color: C().fg2 }}>{props.empty!}</Text>
            </If>
            <Each of={props.items()} key={(a: Approval) => a.id}>
                {(a) => <ApprovalCard approval={a} showAgent={props.showAgent} />}
            </Each>
        </View>
    );
}
