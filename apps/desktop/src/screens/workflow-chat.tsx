// Ask sedge, beside a workflow, an app or a dashboard: a chat of its own for each place (a sedge
// process like any chat tab, with all of sedge's tools), where you say what you want and sedge makes
// or changes it. Each message tells it what you have open and what it looks like now (unsaved
// changes included), so "add a step that…" or "add a tile with…" means this one. What it saves or
// sets up asks you first, here; the screen then shows it, and you can go on by hand.
import {
    cleanup,
    effect,
    Image,
    Picker,
    Scroll,
    signal,
    Text,
    View,
    type ScrollRef,
    type Signal,
} from 'nsh';
import { pointedLabels, withoutContext } from '../ask-places';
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
import { enterMode } from '../prefs';
import { sendMode } from '../turn';
import { TurnStatus } from '../turn-status';
import { bindKeys } from '../keys';
import { showToast } from '../chatmeta';
import { chipLabel, pointedContext, type PointedPart } from '../point';
import { type Item, type PiSession } from '../pi';
import {
    MODE_LABEL,
    MODE_TIP,
    pickModelFor,
    pickPermissionsFor,
    pickThinkingFor,
} from '../pickers';
import { makeChat, sessions } from '../sessions';
import { threadsFor } from '../ask-threads';
import { relative, type Chat } from '../chats';
import { Menu } from 'nsh/desktop';
import { submit, type SlashUi } from '../slash';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { SecretField, TextField } from '../secret-field';
import { Button, Chip, Composer, Muted, Suggestions, Tag, tip } from '../ui';

/**
 * Each place's chat, with what's typed and attached in it, and the parts of its page you pointed
 * at: started the first time it opens.
 */
const places = new Map<
    string,
    {
        session: PiSession;
        typed: Signal<string>;
        attached: Signal<Attachment[]>;
        pointed: Signal<PointedPart[]>;
    }
>();
/** Counts the places started, so reading one that isn't yet follows it once it is. */
const made = signal(0);
const placeOf = (key: string) => {
    let place = places.get(key);
    if (!place) {
        const session = makeChat();
        session.start();
        place = {
            session,
            typed: signal(''),
            attached: signal<Attachment[]>([]),
            pointed: signal<PointedPart[]>([]),
        };
        places.set(key, place);
        made.update((n) => n + 1);
    }
    return place;
};

/** Puts a message in a place's box, ready to send (an app's "Ask sedge to fix it"). */
export const draftIn = (key: string, text: string) => placeOf(key).typed.set(text);

/** The parts of the page pointed at for a place's next message. */
export const pointedIn = (key: string): PointedPart[] => {
    // Reading doesn't start the place's chat: `made` brings a place started later in.
    made();
    return places.get(key)?.pointed() ?? [];
};

/** Adds a part you pointed at to a place's next message (`more`: beside the ones there already). */
export const pointIn = (key: string, part: PointedPart, more = false) => {
    const { pointed } = placeOf(key);
    pointed.set(more ? [...pointed().filter((p) => p.id !== part.id), part] : [part]);
};

/** Takes a saved Ask sedge conversation into its place's panel, to carry on from (from history). */
export const adoptAsk = async (key: string, file: string) => {
    const { session } = placeOf(key);
    if (session.sessionFile() !== file) await session.openSession(file);
};

/**
 * Lets go of a conversation a place's panel has open, so it can open as a chat of its own (from
 * history) without two processes writing one file: the panel starts a new one. False while the panel
 * is working in it.
 */
export const releaseAsk = async (file: string) => {
    for (const place of places.values()) {
        if (place.session.sessionFile() !== file) continue;
        if (place.session.busy()) return false;
        await place.session.newSession();
    }
    return true;
};

/** The places whose panel has carried on from its last conversation this run. */
const resumed = new Set<string>();

/** Each open panel's send, by place: for the dev build's `askApp` (App.tsx). */
const senders = new Map<string, (text: string) => void>();
/** Sends `text` from a place's panel as if typed there; false when that panel isn't open. */
export const sendIn = (key: string, text: string) => {
    const send = senders.get(key);
    send?.(text);
    return send !== undefined;
};

/** What sedge is told about the canvas with each message: the workflow open, as it is now. */
const context = (name: string | null, workflow: Workflow | null, dirty: boolean) =>
    name && workflow
        ? `[On the Workflows screen, "${name}" is open${dirty ? ' with changes not saved yet' : ''}. Its graph now:\n${JSON.stringify(workflow)}\nAs an outline:\n${outlineOf(workflow)}\nTo change it, save it with save_workflow under the same name, keeping each step's x and y.]`
        : '[On the Workflows screen, no workflow open. save_workflow makes one.]';

/** One item of the conversation, read live: a dialog's card turns into its answer once it's given. */
function Line(props: { item: () => Item; session: PiSession }) {
    // The kind stays; what's in it (an answer, streamed text, a tool's state) changes.
    const it = () => props.item() as Item & Record<string, any>;
    switch (props.item().kind) {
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
                    <If when={it().images?.length}>
                        <View
                            style={{
                                flexDirection: 'row',
                                flexWrap: 'wrap',
                                gap: S.xs,
                                marginBottom: withoutContext(it().text).trim() ? S.xs : 0,
                            }}
                        >
                            <Each
                                of={
                                    (it().images ?? []) as Array<{ data: string; mimeType: string }>
                                }
                            >
                                {(img) => (
                                    <Image
                                        src={`data:${img().mimeType};base64,${img().data}`}
                                        style={{
                                            width: z(96),
                                            height: z(72),
                                            objectFit: 'cover',
                                            borderRadius: R.sm,
                                        }}
                                    />
                                )}
                            </Each>
                        </View>
                    </If>
                    <If when={pointedLabels(it().text).length}>
                        <View
                            style={{
                                flexDirection: 'row',
                                flexWrap: 'wrap',
                                gap: S.xs,
                                marginBottom: S.xs,
                            }}
                        >
                            <Each of={pointedLabels(it().text)}>
                                {(label) => <Tag icon="pick" label={label()} />}
                            </Each>
                        </View>
                    </If>
                    <If when={withoutContext(it().text).trim()}>
                        <Text style={{ fontSize: T.ui, color: C().fg, userSelect: 'text' }}>
                            {withoutContext(it().text)}
                        </Text>
                    </If>
                </View>
            );
        case 'assistant':
            return it().text.trim() ? (
                <Text
                    style={{ fontSize: T.ui, lineHeight: z(19), color: C().fg, userSelect: 'text' }}
                >
                    {it().text}
                </Text>
            ) : it().error ? (
                <Text
                    style={{ fontSize: T.ui, lineHeight: z(19), color: DANGER, userSelect: 'text' }}
                >
                    {`The model didn’t answer: ${it().error}`}
                </Text>
            ) : null;
        case 'tool':
            return (
                <Text
                    style={{ fontSize: T.meta, color: it().state === 'error' ? DANGER : C().fg3 }}
                >
                    {`${it().state === 'running' ? '…' : it().state === 'ok' ? '✓' : '✕'} ${it().name}`}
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
                        borderColor: it().answered ? C().border : SEDGE,
                    }}
                >
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        {it().title}
                    </Text>
                    <If when={it().detail}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                lineHeight: z(17),
                                color: C().fg2,
                                userSelect: 'text',
                            }}
                        >
                            {it().detail!}
                        </Text>
                    </If>
                    <If
                        when={!it().answered}
                        else={
                            <Muted>
                                {it().method === 'secret'
                                    ? it().answered === 'saved'
                                        ? 'Saved. It went to the tool, not to the chat.'
                                        : 'Cancelled.'
                                    : `You said ${it().answered}.`}
                            </Muted>
                        }
                    >
                        <If when={it().method === 'secret'}>
                            <SecretField
                                optional={it().optional}
                                onAnswer={(value) =>
                                    props.session.answer(
                                        it() as Extract<Item, { kind: 'dialog' }>,
                                        value,
                                    )
                                }
                            />
                        </If>
                        <If when={it().method === 'text'}>
                            <TextField
                                placeholder={it().placeholder}
                                prefill={it().prefill}
                                onAnswer={(value) =>
                                    props.session.answer(
                                        it() as Extract<Item, { kind: 'dialog' }>,
                                        value,
                                    )
                                }
                            />
                        </If>
                        {/* A question's choices one per line; Yes and No side by side. */}
                        <View
                            style={
                                it().method === 'select'
                                    ? { gap: S.sm, alignItems: 'flex-start' }
                                    : { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }
                            }
                        >
                            <Each of={it().options} key={(o: string) => o}>
                                {(o, i) => (
                                    <Button
                                        label={o()}
                                        wrap
                                        tone={i() === 0 ? 'primary' : 'plain'}
                                        onPress={() =>
                                            props.session.answer(
                                                it() as Extract<Item, { kind: 'dialog' }>,
                                                o(),
                                            )
                                        }
                                    />
                                )}
                            </Each>
                        </View>
                    </If>
                </View>
            );
        case 'notice':
            return <Muted>{it().text}</Muted>;
        default:
            return null;
    }
}

/** Ask sedge beside the workflow canvas. */
export function WorkflowChat(props: {
    name: () => string | null;
    workflow: () => Workflow | null;
    dirty: () => boolean;
    onSettled: () => void;
}) {
    return (
        <AskPanel
            place="workflows"
            context={() => context(props.name(), props.workflow(), props.dirty())}
            intro={{
                title: 'Build it with sedge',
                text: 'Say what should happen and sedge draws it. It asks before it saves, and you can edit what it makes.',
                examples: [
                    'When a CI run fails on main, ask me whether to page the team',
                    'Add a step that waits 10 minutes',
                    'Why did the last run stop?',
                ],
            }}
            placeholder="Ask sedge about workflows"
            onSettled={props.onSettled}
        />
    );
}

/**
 * The panel: what you and sedge said, and where you type. `context` goes first in each message;
 * `onSettled` runs when sedge's run ends, so the screen can take in what it saved.
 */
export function AskPanel(props: {
    place: string;
    context: () => string;
    /** Shown until the first message: what the panel is for, and things to try. */
    intro: { title: string; text: string; examples: string[] };
    placeholder: string;
    onSettled: () => void;
}) {
    const { session, typed, attached, pointed } = placeOf(props.place);
    let list: ScrollRef | undefined;
    let wasBusy = false;
    /** The conversations that worked on this place, newest first (ask-threads.ts). */
    const threads = signal<Chat[]>([]);
    /** Open in a chat tab: not taken into the panel, so no two processes write one file. */
    const elsewhere = (file: string) =>
        sessions().some((s) => s !== session && s.sessionFile() === file);
    const refresh = () =>
        threadsFor(props.place).then((found) => {
            threads.set(found);
            return found;
        });
    // A fresh panel carries on from the last conversation that worked here, once per run.
    void refresh().then((found) => {
        if (resumed.has(props.place) || session.items().length) return;
        resumed.add(props.place);
        const last = found.find((t) => !elsewhere(t.path));
        if (last) void session.openSession(last.path);
    });
    effect(() => {
        const busy = session.busy();
        session.items();
        setTimeout(() => list?.scrollTo({ y: 1e7, animated: false }), 0);
        if (wasBusy && !busy) {
            props.onSettled();
            void refresh();
        }
        wasBusy = busy;
    });
    const current = () => threads().find((t) => t.path === session.sessionFile());
    const pickThread = () =>
        void Menu.popup([
            ...threads().map((t) => ({
                label: t.title,
                detail: relative(t.at),
                checked: t.path === session.sessionFile(),
                disabled: elsewhere(t.path),
                onSelect: () => void session.openSession(t.path),
            })),
            ...(threads().length ? [{ type: 'separator' as const }] : []),
            { label: 'New conversation', onSelect: () => void session.newSession() },
        ]);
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
    const send = (raw: string, alternate = false) => {
        const mode = sendMode(enterMode(), alternate);
        const text = raw.trim();
        // Commands and `!shell` go as typed; anything else with what the canvas shows now.
        if (/^[/!]/.test(text)) {
            typed.set('');
            return void submit(session, text, ui, mode);
        }
        const atts = attached().filter((a) => a.kind !== 'unsupported');
        if (!text && !atts.length) return;
        const problem = problemWith(atts);
        if (problem) return showToast(problem);
        if (!text && pointed().length)
            return showToast('Say what you want to know or change about it.');
        typed.set('');
        attached.set([]);
        const parts = pointed();
        pointed.set([]);
        const said = [props.context(), pointedContext(parts), text].filter(Boolean).join('\n\n');
        if (!atts.length) return session.prompt(said, mode);
        const { message, images } = toPrompt(said, atts);
        session.prompt(message, mode, images);
    };
    bindKeys({ 'mod+enter': () => send(typed(), true) }, { when: 'always' });
    senders.set(props.place, send);
    cleanup(() => {
        if (senders.get(props.place) === send) senders.delete(props.place);
    });
    return (
        <View style={{ flex: 1 }}>
            {/* Which conversation this is: the ones that worked here before, or a new one. */}
            <If when={threads().length > 0}>
                <View
                    style={{
                        flexDirection: 'row',
                        paddingHorizontal: S.md,
                        paddingTop: S.sm,
                        flexShrink: 0,
                    }}
                >
                    <View
                        tooltip={tip(
                            `${threads().length} conversation${threads().length === 1 ? '' : 's'} worked on this`,
                        )}
                        style={{ maxWidth: '100%' }}
                    >
                        <Button
                            label={
                                current()?.title ??
                                (session.items().length ? 'This conversation' : 'New conversation')
                            }
                            menu
                            icon="thread"
                            onPress={pickThread}
                        />
                    </View>
                </View>
            </If>
            <Scroll ref={(r) => (list = r)} style={{ flex: 1 }}>
                <View style={{ padding: S.md, gap: S.md }}>
                    <If when={session.items().length === 0}>
                        <View style={{ gap: S.sm }}>
                            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                                {props.intro.title}
                            </Text>
                            <Text style={{ fontSize: T.meta, color: C().fg2, lineHeight: z(18) }}>
                                {props.intro.text}
                            </Text>
                            <View style={{ marginTop: S.xs }}>
                                <Suggestions
                                    stacked
                                    items={props.intro.examples}
                                    onPick={(text) => typed.set(text)}
                                />
                            </View>
                        </View>
                    </If>
                    <Each of={session.items()} key={(i: Item) => i.id}>
                        {(i) => <Line item={i} session={session} />}
                    </Each>
                </View>
            </Scroll>
            <If when={session.busy()}>
                <TurnStatus
                    session={session}
                    showQuestion={() => list?.scrollTo({ y: 1e7, animated: false })}
                />
            </If>
            <Composer
                value={typed}
                onChange={(v) => typed.set(v)}
                onSend={send}
                canSend={() => attached().length > 0}
                busy={session.busy}
                onStop={() => session.abort()}
                placeholder={
                    session.busy()
                        ? enterMode() === 'steer'
                            ? 'Steer this turn'
                            : 'Queue a message'
                        : props.placeholder
                }
                hint={() => ''}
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
                    <If when={attached().length || pointed().length}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.xs }}>
                            <Each of={pointed()} key={(p: PointedPart) => p.id}>
                                {(p) => (
                                    <View
                                        tooltip={tip('Your question is about this part. Remove it')}
                                    >
                                        <Chip
                                            icon="pick"
                                            label={`${chipLabel(p())} ×`}
                                            active
                                            onPress={() =>
                                                pointed.set(
                                                    pointed().filter((x) => x.id !== p().id),
                                                )
                                            }
                                        />
                                    </View>
                                )}
                            </Each>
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
