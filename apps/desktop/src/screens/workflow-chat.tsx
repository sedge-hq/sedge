// Ask sedge, beside the workflow canvas: a chat of its own (a sedge process like any chat tab) where
// you say what you want and sedge drafts, changes or explains workflows with its workflow tools
// (workflows, save_workflow, workflow_runs…). Each message tells it which workflow you have open and
// what it looks like now, unsaved changes included, so "add a step that…" means this one. What it
// saves asks you first, here; the canvas then shows it, and you can go on editing by hand.
import { effect, Picker, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { outlineOf, type Workflow } from '../../../../packages/core/src/workflow-graph';
import {
    fromFile,
    fromText,
    LIMITS,
    problemWith,
    readDropped,
    sizeWords,
    toPrompt,
    type Attachment,
} from '../attachments';
import { showToast } from '../chatmeta';
import { type Item, type PiSession } from '../pi';
import {
    MODE_LABEL,
    MODE_TIP,
    pickModelFor,
    pickPermissionsFor,
    pickThinkingFor,
} from '../pickers';
import { makeChat } from '../sessions';
import { submit, type SlashUi } from '../slash';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Button, Chip, Composer, Muted, tip } from '../ui';

let chat: PiSession | undefined;
const typed = signal('');
/** Files and images going with the next message. */
const attached = signal<Attachment[]>([]);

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
    const attach = (list: Attachment[]) => {
        if (!list.length) return;
        attached.set([...attached(), ...list]);
        const p = problemWith(attached());
        if (p) showToast(p);
    };
    const pickFiles = () =>
        void Picker.pickFiles({ multiple: true, limit: LIMITS.images })
            .then(async (picked) =>
                attach(
                    await Promise.all(
                        picked.map((p) =>
                            p.file && p.status === 'read'
                                ? fromFile(p.file)
                                : Promise.resolve({
                                      id: `big${p.name}`,
                                      name: p.name,
                                      size: p.size,
                                      mimeType: p.type,
                                      kind: 'unsupported' as const,
                                      problem: `Too big to send (${sizeWords(p.size)}).`,
                                  }),
                        ),
                    ),
                ),
            )
            .catch((e) => session.fail('attach those files', e));
    /** `/model`, `/thinking`, `/permissions` and the rest act on this panel's chat. */
    const ui: SlashUi = {
        pickModel: () => pickModelFor(session),
        pickThinking: () => pickThinkingFor(session),
        pickPermissions: () => pickPermissionsFor(session),
        rewind: () => session.note('Rewinding is in chats; this panel keeps going forward.'),
        findChat: () => session.note('Chats are in the sidebar.'),
        setDraft: (text) => typed.set(text),
    };
    const send = (raw: string) => {
        const text = raw.trim();
        // Commands and `!shell` go as typed; anything else with what the canvas shows now.
        if (/^[/!]/.test(text)) {
            typed.set('');
            return void submit(session, text, ui);
        }
        const atts = attached().filter((a) => a.kind !== 'unsupported');
        if (!text && !atts.length) return;
        const problem = problemWith(atts);
        if (problem) return showToast(problem);
        typed.set('');
        attached.set([]);
        const said = `${context(props.name(), props.workflow(), props.dirty())}\n\n${text}`;
        if (!atts.length) return session.prompt(said);
        const { message, images } = toPrompt(said, atts);
        session.prompt(message, 'followUp', images);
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
            <Composer
                value={typed}
                onChange={(v) => typed.set(v)}
                onSend={send}
                canSend={() => attached().length > 0}
                busy={session.busy}
                onStop={() => session.abort()}
                placeholder={session.busy() ? 'Queue a message' : 'Ask sedge about workflows'}
                onPaste={(e) => {
                    if (e.files.length || e.uris.length)
                        return void readDropped({
                            files: e.files.map((f) => ({
                                file: f,
                                name: f.name,
                                type: f.type,
                                size: f.size,
                            })),
                            uris: e.uris,
                        }).then(attach);
                    if (e.tooLarge.length)
                        showToast(
                            `${e.tooLarge[0]!.name} is too big to paste (${sizeWords(e.tooLarge[0]!.size)}).`,
                        );
                    if (!e.text) return;
                    if (e.text.length > LIMITS.pasteAsFile) return attach([fromText(e.text)]);
                    typed.set(typed() + e.text);
                }}
                onDrop={(e) => void readDropped(e).then(attach)}
                above={
                    <If when={attached().length}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.xs }}>
                            <Each of={attached()} key={(a: Attachment) => a.id}>
                                {(a) => (
                                    <View tooltip={tip(a().problem ?? 'Remove it')}>
                                        <Chip
                                            icon="file"
                                            label={`${a().name} ×`}
                                            active={a().kind !== 'unsupported'}
                                            onPress={() =>
                                                attached.set(
                                                    attached().filter((x) => x.id !== a().id),
                                                )
                                            }
                                        />
                                    </View>
                                )}
                            </Each>
                        </View>
                    </If>
                }
                chips={
                    <View
                        style={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            gap: S.xs,
                            flexShrink: 1,
                        }}
                    >
                        <View tooltip={tip('Attach files or images (or drop or paste them)')}>
                            <Chip round icon="plus" label="" onPress={pickFiles} />
                        </View>
                        <View tooltip={tip('The model this panel talks to')}>
                            <Chip label={`${session.modelName()} ▾`} onPress={ui.pickModel} />
                        </View>
                        <Chip
                            icon="brain"
                            label={`${session.thinking()} ▾`}
                            onPress={ui.pickThinking}
                        />
                        <View tooltip={tip(MODE_TIP[session.chatMode()])}>
                            <Chip
                                icon="shield"
                                label={`${MODE_LABEL[session.chatMode()]} ▾`}
                                active={session.asksFirst()}
                                onPress={ui.pickPermissions}
                            />
                        </View>
                    </View>
                }
            />
        </View>
    );
}
