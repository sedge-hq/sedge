// Ask sedge, beside the workflow canvas: a chat of its own (a sedge process like any chat tab) where
// you say what you want and sedge drafts, changes or explains workflows with its workflow tools
// (workflows, save_workflow, workflow_runs…). Each message tells it which workflow you have open and
// what it looks like now, unsaved changes included, so "add a step that…" means this one. What it
// saves asks you first, here; the canvas then shows it, and you can go on editing by hand.
import { effect, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { Input } from 'nsh/base';
import { outlineOf, type Workflow } from '../../../../packages/core/src/workflow-graph';
import { type Item, type PiSession } from '../pi';
import { makeChat } from '../sessions';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Button, Muted } from '../ui';

let chat: PiSession | undefined;
const typed = signal('');

/** The chat, started the first time the panel opens. */
const builder = () => {
    if (!chat) {
        chat = makeChat();
        chat.start();
    }
    return chat;
};

/** What sedge is told about the canvas with each message: the workflow open, as it is now. */
const context = (name: string | null, workflow: Workflow | null, dirty: boolean) =>
    name && workflow
        ? `[On the Workflows screen, "${name}" is open${dirty ? ' with changes not saved yet' : ''}. Its graph now:\n${JSON.stringify(workflow)}\nAs an outline:\n${outlineOf(workflow)}\nTo change it, save it with save_workflow under the same name, keeping each step's x and y.]`
        : '[On the Workflows screen, no workflow open. save_workflow makes one.]';

function Line(props: { item: Item; session: PiSession }) {
    const it = props.item;
    switch (it.kind) {
        case 'user':
            return (
                <View
                    style={{
                        alignSelf: 'flex-end',
                        maxWidth: '85%',
                        padding: S.sm,
                        borderRadius: R.md,
                        backgroundColor: C().raised,
                    }}
                >
                    <Text style={{ fontSize: T.ui, color: C().fg, userSelect: 'text' }}>
                        {it.text.replace(/^\[On the Workflows screen[\s\S]*?\]\n\n/, '')}
                    </Text>
                </View>
            );
        case 'assistant':
            return it.text.trim() ? (
                <Text
                    style={{ fontSize: T.ui, lineHeight: z(19), color: C().fg, userSelect: 'text' }}
                >
                    {it.text}
                </Text>
            ) : null;
        case 'tool':
            return (
                <Text
                    style={{ fontSize: T.meta, color: it.state === 'error' ? '#e5534b' : C().fg3 }}
                >
                    {`${it.state === 'running' ? '…' : it.state === 'ok' ? '✓' : '✕'} ${it.name}`}
                </Text>
            );
        case 'dialog':
            return (
                <View
                    style={{
                        gap: S.sm,
                        padding: S.sm,
                        borderRadius: R.md,
                        borderWidth: 1,
                        borderColor: it.answered ? C().border : SEDGE,
                    }}
                >
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        {it.title}
                    </Text>
                    <If when={it.detail}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                fontFamily: 'monospace',
                                color: C().fg2,
                                userSelect: 'text',
                            }}
                        >
                            {it.detail!}
                        </Text>
                    </If>
                    <If when={!it.answered} else={<Muted>{`You said ${it.answered}.`}</Muted>}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                            <Each of={it.options} key={(o: string) => o}>
                                {(o, i) => (
                                    <Button
                                        label={o()}
                                        tone={i() === 0 ? 'primary' : 'plain'}
                                        onPress={() => props.session.answer(it, o())}
                                    />
                                )}
                            </Each>
                        </View>
                    </If>
                </View>
            );
        case 'notice':
            return <Muted>{it.text}</Muted>;
        default:
            return null;
    }
}

/**
 * The panel: what you and sedge said, and where you type. `onSaved` runs when sedge's run ends, so
 * the canvas can take in what it saved.
 */
export function WorkflowChat(props: {
    name: () => string | null;
    workflow: () => Workflow | null;
    dirty: () => boolean;
    onSettled: () => void;
}) {
    const session = builder();
    let list: ScrollRef | undefined;
    let wasBusy = false;
    effect(() => {
        const busy = session.busy();
        session.items();
        setTimeout(() => list?.scrollTo({ y: 1e7, animated: false }), 0);
        if (wasBusy && !busy) props.onSettled();
        wasBusy = busy;
    });
    const send = () => {
        const text = typed().trim();
        if (!text) return;
        typed.set('');
        session.prompt(`${context(props.name(), props.workflow(), props.dirty())}\n\n${text}`);
    };
    return (
        <View style={{ flex: 1 }}>
            <Scroll ref={(r) => (list = r)} style={{ flex: 1 }}>
                <View style={{ padding: S.md, gap: S.md }}>
                    <If when={session.items().length === 0}>
                        <Muted>
                            Tell sedge what should happen, and it draws it: "when a CI run fails on
                            main, ask me whether to page the team", "add a step that waits 10
                            minutes", "why did the last run stop?". It asks before it saves; you can
                            edit what it makes.
                        </Muted>
                    </If>
                    <Each of={session.items()} key={(i: Item) => i.id}>
                        {(i) => <Line item={i()} session={session} />}
                    </Each>
                    <If when={session.busy()}>
                        <Muted>sedge is working…</Muted>
                    </If>
                </View>
            </Scroll>
            <View
                style={{
                    flexDirection: 'row',
                    gap: S.sm,
                    padding: S.sm,
                    borderTopWidth: 1,
                    borderColor: C().border,
                }}
            >
                <Input
                    value={typed()}
                    placeholder="Ask sedge to make or change a workflow"
                    onChange={({ value }) => typed.set(value)}
                    onSubmit={send}
                    submitBehavior="submit"
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        paddingHorizontal: S.sm,
                        paddingVertical: z(6),
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.sm,
                        color: C().fg,
                        backgroundColor: C().sunken,
                        placeholderColor: C().fg3,
                    }}
                />
                <Button label="Send" tone="primary" disabled={!typed().trim()} onPress={send} />
            </View>
        </View>
    );
}
