// Models: new chats' default, sedge's default model (Change…), and every provider pi knows (the daemon's
// ModelProviders), searchable, with how many models each has and whether you're signed in. Signing
// in runs in the daemon, as the TUI's /login does (StartModelSignIn streams the steps: a page to
// open, a device code, a key to type, a choice; AnswerModelSignIn answers them), so the app and
// the terminal share one set of logins. Sign out is SignOutModel; a key from the environment stays.
import { Clipboard, Image, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { markSource, providerMark } from '../brand';
import { messageOf } from '../daemon';
import { Icon } from '../glyphs';
import { pickModel, pickThinking, THINKING_WORDS } from '../pickers';
import {
    chatDefault,
    differsFromSedge,
    loadChatDefault,
    modelName,
    pickChatModel,
    setChatDefault,
    useSedgeDefault,
} from '../chat-default';
import {
    byFamiliarity,
    methodName,
    otherWay,
    providerLine,
    providerMatches,
    providerName,
} from '../provider-words';
import { openExternal } from '../run';
import { chatsSignedIn } from '../tabs';
import { endpointNamed, Endpoints, openEndpoint } from './endpoints';
import { finding, LocalModels } from './local-models';
import { front } from '../sessions';
import { chosenModel, splitSetting } from '../model-order';
import { daemon, models, pi, refreshSettings } from '../store';
import { Popup } from '../popup';
import { C, R, S, SEDGE, SEDGE_DIM, T, z, DANGER, DANGER_DIM, DANGER_EDGE } from '../theme';
import { Button, Header, Muted, RowAction } from '../ui';

export type Method = {
    type: 'oauth' | 'api_key';
    name: string;
    label?: string;
    subscription?: boolean;
};
export type ModelProvider = {
    id: string;
    name: string;
    methods: Method[];
    signedIn?: { type: 'oauth' | 'api_key'; source?: string };
    models: number;
};
type Notice =
    | { type: 'info'; message: string; links?: Array<{ url: string; label?: string }> }
    | { type: 'auth_url'; url: string; instructions?: string }
    | {
          type: 'device_code';
          userCode: string;
          verificationUri: string;
          openBrowserOnConfirm?: boolean;
          copyCodeOnConfirm?: boolean;
          expiresInSeconds?: number;
      }
    | { type: 'progress'; message: string };
type Question =
    | { type: 'text' | 'secret' | 'manual_code'; message: string; placeholder?: string }
    | {
          type: 'select';
          message: string;
          options: Array<{ id: string; label: string; description?: string }>;
      };
type Step =
    | { _tag: 'Notice'; notice: Notice }
    | { _tag: 'Question'; id: string; question: Question }
    | { _tag: 'Withdrawn'; id: string }
    | { _tag: 'SignedIn'; type: string; source?: string };

export const providers = signal<ModelProvider[]>([]);
/** Whether the list has been read: an empty one before that says nothing. */
export const providersLoaded = signal(false);
const query = signal('');
const onlySignedIn = signal(false);
const note = signal<{ text: string; tone: 'ok' | 'error' } | null>(null);

export async function loadProviders() {
    const list = await daemon.call<ModelProvider[]>('ModelProviders').catch(() => null);
    if (!list) return;
    providers.set(list);
    providersLoaded.set(true);
}
// Also whenever sedge comes up: on a first run the setup is open before there's one to ask.
daemon.onConnect(() => void loadProviders());
export const signedIn = (p: ModelProvider) => !!p.signedIn;

/** A running sign-in: what it has shown and what it asks now. */
type Flow = {
    /** Which sign-in this is: an earlier one's late steps aren't this one's. */
    run: number;
    provider: ModelProvider;
    method: Method;
    streamId: string | null;
    notices: Notice[];
    questions: Array<{ id: string; question: Question }>;
    done: boolean;
    error: string | null;
    /** The way it signs in, when it has two: in the browser, or with a code to type there. */
    how: 'browser' | 'code';
    canUseCode: boolean;
};
export const flow = signal<Flow | null>(null);
let runs = 0;
const answer = signal('');

/** Which of a login's ways `how` means; null when it isn't a question about that. */
const wayOf = (question: Question, how: Flow['how']) => {
    if (question.type !== 'select' || !question.options.some((o) => o.id === 'browser'))
        return null;
    return question.options.find((o) => (o.id === 'browser') === (how === 'browser'))?.id ?? null;
};

export function startSignIn(provider: ModelProvider, method: Method, how: Flow['how'] = 'browser') {
    closeSignIn();
    answer.set('');
    let opened = false;
    const run = ++runs;
    flow.set({
        run,
        provider,
        method,
        streamId: null,
        notices: [],
        questions: [],
        done: false,
        error: null,
        how,
        canUseCode: false,
    });
    const update = (f: (x: Flow) => Flow) => {
        const now = flow();
        if (now?.run === run) flow.set(f(now));
    };
    void daemon
        .stream<Step>(
            'StartModelSignIn',
            { provider: provider.id, method: method.type },
            (steps) => {
                for (const step of steps) {
                    // pi asks "browser or code" first: the browser, unless you chose a code.
                    const way = step._tag === 'Question' ? wayOf(step.question, how) : null;
                    if (way && step._tag === 'Question') {
                        update((x) => ({ ...x, canUseCode: true }));
                        void daemon
                            .call('AnswerModelSignIn', { id: step.id, value: way })
                            .catch((e) => update((x) => ({ ...x, error: messageOf(e) })));
                        continue;
                    }
                    if (step._tag === 'Notice' && step.notice.type === 'auth_url' && !opened) {
                        opened = true;
                        void openExternal(step.notice.url);
                    }
                    update((x) => {
                        if (step._tag === 'Notice')
                            return {
                                ...x,
                                notices: [
                                    ...x.notices.filter(
                                        (n) => n.type !== step.notice.type || n.type === 'info',
                                    ),
                                    step.notice,
                                ],
                            };
                        if (step._tag === 'Question')
                            return {
                                ...x,
                                questions: [
                                    ...x.questions,
                                    { id: step.id, question: step.question },
                                ],
                            };
                        if (step._tag === 'Withdrawn')
                            return { ...x, questions: x.questions.filter((q) => q.id !== step.id) };
                        return { ...x, done: true, questions: [] };
                    });
                }
            },
            (id) => update((x) => ({ ...x, streamId: id })),
        )
        .then(
            () => (
                update((x) => ({ ...x, done: true })),
                void loadProviders(),
                void refreshSettings(),
                // The chat is a process of its own, which only looks for logins when it starts.
                void chatsSignedIn()
            ),
            (e) => update((x) => ({ ...x, error: messageOf(e), questions: [] })),
        );
}

export function closeSignIn() {
    const f = flow();
    if (f && !f.done && !f.error) {
        for (const q of f.questions)
            void daemon
                .call('AnswerModelSignIn', { id: q.id, cancel: true })
                .catch(() => undefined);
        if (f.streamId) daemon.interrupt(f.streamId);
    }
    flow.set(null);
    answer.set('');
}

function reply(id: string, value: string) {
    void daemon
        .call('AnswerModelSignIn', { id, value })
        .catch((e) => flow() && flow.set({ ...flow()!, error: messageOf(e) }));
    flow() && flow.set({ ...flow()!, questions: flow()!.questions.filter((q) => q.id !== id) });
    answer.set('');
}

async function signOut(p: ModelProvider) {
    try {
        await daemon.call('SignOutModel', { provider: p.id });
        note.set({ text: `Signed out of ${p.name}.`, tone: 'ok' });
    } catch (e) {
        note.set({ text: messageOf(e), tone: 'error' });
    }
    await loadProviders();
}

export function ProviderRow(props: { p: () => ModelProvider; first: () => boolean }) {
    const p = props.p;
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                paddingHorizontal: S.lg,
                paddingVertical: S.sm + 2,
                borderTopWidth: props.first() ? 0 : 1,
                borderColor: C().border,
            }}
        >
            <View
                style={{
                    width: z(30),
                    height: z(30),
                    borderRadius: R.sm,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: C().sunken,
                    flexShrink: 0,
                }}
            >
                {/* The provider's mark from Simple Icons (brand.ts), else a neutral letter. */}
                <If
                    when={providerMark(p().id)}
                    else={
                        <Text style={{ fontSize: T.ui, fontWeight: '700', color: C().fg2 }}>
                            {providerName(p()).slice(0, 1)}
                        </Text>
                    }
                >
                    <Image
                        src={markSource(providerMark(p().id)!, C().fg)}
                        style={{ width: z(16), height: z(16) }}
                    />
                </If>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <Text
                        style={{
                            fontSize: T.ui,
                            fontWeight: '600',
                            color: C().fg,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                            flexShrink: 1,
                        }}
                    >
                        {providerName(p())}
                    </Text>
                    <If when={p().signedIn}>
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: z(3),
                                paddingHorizontal: S.xs + 2,
                                height: z(18),
                                borderRadius: R.round(z(18)),
                                backgroundColor: SEDGE_DIM,
                            }}
                        >
                            <Icon name="check" size={10} color={SEDGE} />
                            <Text style={{ fontSize: z(10.5), color: SEDGE }}>
                                {p().signedIn?.type === 'api_key' ? 'Key configured' : 'Signed in'}
                            </Text>
                        </View>
                    </If>
                </View>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg3,
                        numberOfLines: 2,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {providerLine(p())}
                </Text>
            </View>
            <If
                when={p().signedIn}
                else={
                    <View style={{ flexDirection: 'row', gap: S.sm, flexShrink: 0 }}>
                        <Each of={p().methods}>
                            {(m) => (
                                <RowAction
                                    label={methodName(m())}
                                    onPress={() =>
                                        // Its key is nothing without the address of your resource.
                                        p().id === 'azure'
                                            ? openEndpoint('Azure OpenAI', chooseModelIfNone)
                                            : startSignIn(p(), m())
                                    }
                                />
                            )}
                        </Each>
                    </View>
                }
            >
                <If when={!p().signedIn?.source} else={<Muted>Managed externally</Muted>}>
                    <RowAction label="Sign out" onPress={() => void signOut(p())} />
                </If>
            </If>
        </View>
    );
}

function NoticeView(props: { n: () => Notice }) {
    const n = props.n;
    return (
        <View style={{ gap: S.sm }}>
            {() => {
                const x = n();
                switch (x.type) {
                    case 'info':
                        return (
                            <View style={{ gap: S.xs }}>
                                <Text style={{ fontSize: T.ui, color: C().fg2 }}>{x.message}</Text>
                                {(x.links ?? []).map((l) => (
                                    <View style={{ alignSelf: 'flex-start' }}>
                                        <Button
                                            label={l.label ?? l.url}
                                            onPress={() => void openExternal(l.url)}
                                        />
                                    </View>
                                ))}
                            </View>
                        );
                    case 'auth_url':
                        return (
                            <View style={{ gap: S.sm }}>
                                <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                                    The sign-in page is open in your browser. Sign in there: this
                                    goes on by itself.
                                </Text>
                                <View style={{ alignSelf: 'flex-start' }}>
                                    <Button
                                        label="Open the page again"
                                        onPress={() => void openExternal(x.url)}
                                    />
                                </View>
                            </View>
                        );
                    case 'device_code':
                        return (
                            <View
                                style={{
                                    gap: S.sm,
                                    alignItems: 'center',
                                    padding: S.md,
                                    borderRadius: R.md,
                                    backgroundColor: C().sunken,
                                }}
                            >
                                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                    Enter this code on the provider's page:
                                </Text>
                                <Text
                                    style={{
                                        fontSize: z(30),
                                        fontWeight: '700',
                                        fontFamily: 'monospace',
                                        letterSpacing: z(3),
                                        color: C().fg,
                                        userSelect: 'text',
                                    }}
                                >
                                    {x.userCode}
                                </Text>
                                <View style={{ flexDirection: 'row', gap: S.sm }}>
                                    <Button
                                        label="Copy"
                                        onPress={() => void Clipboard.writeText(x.userCode)}
                                    />
                                    <Button
                                        label="Open the page"
                                        tone="primary"
                                        onPress={() => void openExternal(x.verificationUri)}
                                    />
                                </View>
                            </View>
                        );
                    case 'progress':
                        return (
                            <Text style={{ fontSize: T.meta, color: C().fg3 }}>{x.message}</Text>
                        );
                }
            }}
        </View>
    );
}

function QuestionView(props: { q: () => { id: string; question: Question } }) {
    const field = {
        fontSize: T.ui,
        paddingHorizontal: S.sm + 2,
        height: z(32),
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        backgroundColor: C().sunken,
        color: C().fg,
        placeholderColor: C().fg3,
    } as const;
    return (
        <View style={{ gap: S.sm }}>
            {() => {
                const { id, question } = props.q();
                if (question.type === 'select')
                    return (
                        <View style={{ gap: S.xs }}>
                            <Text style={{ fontSize: T.ui, color: C().fg }}>
                                {question.message}
                            </Text>
                            {question.options.map((o) => (
                                <View
                                    role="button"
                                    onPress={() => reply(id, o.id)}
                                    style={{
                                        padding: S.sm + 2,
                                        borderRadius: R.sm,
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        backgroundColor: C().sunken,
                                        gap: z(2),
                                    }}
                                >
                                    <Text
                                        style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}
                                    >
                                        {o.label}
                                    </Text>
                                    <If when={o.description}>
                                        <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                            {o.description!}
                                        </Text>
                                    </If>
                                </View>
                            ))}
                        </View>
                    );
                return (
                    <View style={{ gap: S.xs }}>
                        <Text style={{ fontSize: T.ui, color: C().fg }}>
                            {question.type === 'manual_code'
                                ? "Signed in, but nothing happened here? Paste the address of the page you ended on, even if it didn't load:"
                                : question.message}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: S.sm }}>
                            <Input
                                autoFocus={question.type !== 'manual_code'}
                                masked={question.type === 'secret'}
                                value={answer()}
                                onChange={({ value }) => answer.set(value)}
                                onSubmit={() => answer().trim() && reply(id, answer().trim())}
                                submitBehavior="submit"
                                placeholder={
                                    question.placeholder ??
                                    (question.type === 'manual_code'
                                        ? 'http://localhost…'
                                        : question.type === 'secret'
                                          ? 'Paste the key'
                                          : '')
                                }
                                style={{ ...field, flex: 1 }}
                            />
                            <Button
                                label="Continue"
                                tone="primary"
                                disabled={!answer().trim()}
                                onPress={() => reply(id, answer().trim())}
                            />
                        </View>
                    </View>
                );
            }}
        </View>
    );
}

/** Match the complete provider and model id. A reasoning level may follow the id. */
export const currentSedgeModel = () => chosenModel(models());

/** sedge's model, chosen from the signed-in providers' models. */
export const chooseSedgeModel = () => {
    const chat = front();
    pickModel(
        (models()?.available ?? []).map((m) => m.id),
        currentSedgeModel()?.id ?? null,
        (id) => {
            if (!id) return;
            void daemon
                .call('SetModel', { agent: null, connection: null, model: id })
                .then(async () => {
                    await refreshSettings();
                    if (chat.items().some((item) => item.kind === 'user')) return;
                    const at = id.indexOf('/');
                    await chat.setModel(id.slice(0, at), id.slice(at + 1));
                })
                .catch((e) => chat.fail('change the model', e));
        },
    );
};
/** Right after signing in: without a model of its own, sedge still couldn't do anything. */
export const chooseModelIfNone = () =>
    void refreshSettings().then(() => {
        if (!currentSedgeModel() && models()?.available.length) chooseSedgeModel();
    });

/** The Models page's sign-in: the panel over a scrim (onboarding shows the same panel in place). */
export function SignInSheet() {
    return (
        <Popup
            label={`Sign in to ${providerName(flow()!.provider)}`}
            onClose={closeSignIn}
            width={480}
            top={90}
            backdropCloses={false}
            // The panel is its own card (onboarding shows it in place).
            style={{ borderWidth: 0, backgroundColor: 'transparent', boxShadow: 'none' }}
        >
            <SignInPanel width="100%" onDone={chooseModelIfNone} />
        </Popup>
    );
}

/**
 * A running sign-in (`flow`): the page to open, the device code, the questions, then done or the
 * error, with Cancel, Try again or Done. `onDone` runs after Done (onboarding goes on to choosing
 * a model); Cancel and Close only close it.
 */
export function SignInPanel(props: { width: number | '100%'; onDone?: () => void }) {
    const f = () => flow()!;
    /** Another provider's login for the same account, when this one failed. */
    const fallback = () => providers().find((p) => p.id === otherWay(f().provider.id));
    return (
        <View
            style={{
                width: props.width,
                borderRadius: R.lg,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().raised,
                padding: S.xl,
                gap: S.md,
                boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
            }}
        >
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                {f().done
                    ? `Signed in to ${providerName(f().provider)}`
                    : f().method.type === 'api_key'
                      ? `${providerName(f().provider)}: API key`
                      : `Sign in to ${providerName(f().provider)}`}
            </Text>
            <If when={!f().done && !f().error}>
                <Each of={f().notices}>{(n) => <NoticeView n={n} />}</Each>
                <Each of={f().questions} key={(q: { id: string; question: Question }) => q.id}>
                    {(q) => <QuestionView q={q} />}
                </Each>
                <If when={f().notices.length === 0 && f().questions.length === 0}>
                    <Muted>Starting…</Muted>
                </If>
            </If>
            <If when={f().done}>
                <Text
                    style={{ fontSize: T.ui, color: C().fg2 }}
                >{`Its models are ready for sedge and your chats.`}</Text>
            </If>
            <If when={f().error}>
                <View
                    style={{
                        padding: S.sm + 2,
                        borderRadius: R.sm,
                        borderWidth: 1,
                        borderColor: DANGER_EDGE,
                        backgroundColor: DANGER_DIM,
                    }}
                >
                    <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                        {f().error ?? ''}
                    </Text>
                </View>
            </If>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                <If when={f().canUseCode && !f().done}>
                    <Button
                        label={f().how === 'browser' ? 'Use a code instead' : 'Use the browser'}
                        onPress={() =>
                            startSignIn(
                                f().provider,
                                f().method,
                                f().how === 'browser' ? 'code' : 'browser',
                            )
                        }
                    />
                </If>
                <If when={f().error && f().method.type === 'oauth' && fallback()}>
                    <Button
                        label="Try another way"
                        onPress={() =>
                            startSignIn(
                                fallback()!,
                                fallback()!.methods.find((m) => m.type === 'oauth')!,
                            )
                        }
                    />
                </If>
                <If when={f().error}>
                    <Button
                        label="Try again"
                        onPress={() => startSignIn(f().provider, f().method, f().how)}
                    />
                </If>
                <Button
                    label={f().done ? 'Done' : f().error ? 'Close' : 'Cancel'}
                    tone={f().done ? 'primary' : 'plain'}
                    onPress={() => {
                        const done = f().done;
                        closeSignIn();
                        if (done) props.onDone?.();
                    }}
                />
            </View>
        </View>
    );
}

const split = (setting: string | null | undefined) => splitSetting(setting, models()?.available);
const nameOf = (id: string | null) =>
    id ? (models()?.available.find((m) => m.id === id)?.name ?? id.split('/').pop()!) : '—';

export function Models() {
    void refreshSettings();
    void loadChatDefault();
    void loadProviders();
    const list = () => {
        const q = query().trim().toLowerCase();
        return providers()
            .filter((p) => providerMatches(p, q) && (!onlySignedIn() || signedIn(p)))
            .sort((a, b) => Number(signedIn(b)) - Number(signedIn(a)) || byFamiliarity(a, b));
    };
    const daemonSetting = () => split(models()?.daemon);
    const setDefault = (model: string | null) =>
        void daemon
            .call('SetModel', { agent: null, connection: null, model })
            .then(refreshSettings, (e) => note.set({ text: messageOf(e), tone: 'error' }));
    return (
        <View style={{ flex: 1 }}>
            <Header title="Models" />
            <If
                when={finding()}
                else={
                    <Scroll style={{ flex: 1 }}>
                        <View style={{ alignItems: 'center', padding: S.xl }}>
                            <View style={{ width: '100%', maxWidth: z(720), gap: S.lg }}>
                                <View
                                    style={{
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        borderRadius: R.md,
                                        backgroundColor: C().raised,
                                    }}
                                >
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: S.lg,
                                            paddingHorizontal: S.lg,
                                            paddingVertical: S.md,
                                        }}
                                    >
                                        <View style={{ flex: 1, gap: z(2) }}>
                                            <Text
                                                style={{
                                                    fontSize: T.ui,
                                                    fontWeight: '600',
                                                    color: C().fg,
                                                }}
                                            >
                                                New chats
                                            </Text>
                                            <Text
                                                style={{ fontSize: T.meta, color: C().fg2 }}
                                            >{`${modelName(chatDefault().model, pi.models())} · ${(THINKING_WORDS[chatDefault().thinking ?? ''] ?? 'default').split(':')[0]!.toLowerCase()} thinking. What a new chat starts on, here and in the terminal; change one chat from its composer.${differsFromSedge(chatDefault(), models()?.daemon) ? " Not the same as sedge's default model." : ''}`}</Text>
                                        </View>
                                        <If
                                            when={differsFromSedge(chatDefault(), models()?.daemon)}
                                        >
                                            <Button
                                                label="Use sedge's"
                                                onPress={() =>
                                                    void useSedgeDefault(models()?.daemon).catch(
                                                        (e) =>
                                                            note.set({
                                                                text: messageOf(e),
                                                                tone: 'error',
                                                            }),
                                                    )
                                                }
                                            />
                                        </If>
                                        <Button
                                            label="Change"
                                            onPress={() =>
                                                pickChatModel(pi.models(), pickModel, (e) =>
                                                    note.set({ text: messageOf(e), tone: 'error' }),
                                                )
                                            }
                                        />
                                        <Button
                                            label="Thinking…"
                                            onPress={() =>
                                                pickThinking(
                                                    chatDefault().thinking,
                                                    (level) =>
                                                        void setChatDefault({
                                                            thinking: level,
                                                        }).catch((e) =>
                                                            note.set({
                                                                text: messageOf(e),
                                                                tone: 'error',
                                                            }),
                                                        ),
                                                )
                                            }
                                        />
                                    </View>
                                </View>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.lg,
                                        paddingHorizontal: S.lg,
                                        paddingVertical: S.md,
                                        borderTopWidth: 1,
                                        borderColor: C().border,
                                    }}
                                >
                                    <View style={{ flex: 1, gap: z(2) }}>
                                        <Text
                                            style={{
                                                fontSize: T.ui,
                                                fontWeight: '600',
                                                color: C().fg,
                                            }}
                                        >
                                            sedge's default model
                                        </Text>
                                        <Text
                                            style={{ fontSize: T.meta, color: C().fg2 }}
                                        >{`${nameOf(daemonSetting().id)} · ${(THINKING_WORDS[daemonSetting().level ?? ''] ?? 'default').split(':')[0]!.toLowerCase()} thinking. Agents, signals and channels use it unless they have their own.`}</Text>
                                    </View>
                                    <Button
                                        label="Change"
                                        onPress={() =>
                                            pickModel(
                                                (models()?.available ?? []).map((m) => m.id),
                                                daemonSetting().id,
                                                (id) =>
                                                    id &&
                                                    setDefault(
                                                        `${id}${daemonSetting().level ? `:${daemonSetting().level}` : ''}`,
                                                    ),
                                            )
                                        }
                                    />
                                    <Button
                                        label="Thinking…"
                                        onPress={() => {
                                            const { id } = daemonSetting();
                                            if (id)
                                                pickThinking(daemonSetting().level, (level) =>
                                                    setDefault(`${id}:${level}`),
                                                );
                                        }}
                                    />
                                </View>
                                <LocalModels />
                                <Endpoints onAdded={chooseModelIfNone} />
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                    }}
                                >
                                    <Text
                                        style={{
                                            flex: 1,
                                            fontSize: T.title,
                                            fontWeight: '600',
                                            color: C().fg,
                                        }}
                                    >
                                        AI model providers
                                    </Text>
                                    <Text
                                        style={{ fontSize: T.meta, color: C().fg3 }}
                                    >{`${providers().filter(signedIn).length} of ${providers().length} signed in`}</Text>
                                </View>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                    }}
                                >
                                    <View
                                        style={{
                                            flex: 1,
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: S.sm,
                                            height: z(32),
                                            paddingHorizontal: S.sm + 2,
                                            borderRadius: R.sm,
                                            backgroundColor: C().sunken,
                                            borderWidth: 1,
                                            borderColor: C().border,
                                        }}
                                    >
                                        <Icon name="search" size={13} color={C().fg3} />
                                        <Input
                                            value={query()}
                                            onChange={({ value }) => query.set(value)}
                                            placeholder="Search providers"
                                            style={{
                                                flex: 1,
                                                fontSize: T.ui,
                                                padding: 0,
                                                borderWidth: 0,
                                                backgroundColor: 'transparent',
                                                color: C().fg,
                                                placeholderColor: C().fg3,
                                            }}
                                        />
                                    </View>
                                    <Button
                                        label={onlySignedIn() ? 'Signed in ✓' : 'Signed in'}
                                        tone={onlySignedIn() ? 'primary' : 'plain'}
                                        onPress={() => onlySignedIn.set(!onlySignedIn())}
                                    />
                                </View>
                                <If when={note()}>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            color: note()?.tone === 'error' ? DANGER : SEDGE,
                                        }}
                                    >
                                        {note()?.text ?? ''}
                                    </Text>
                                </If>
                                <View
                                    style={{
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        borderRadius: R.md,
                                        backgroundColor: C().raised,
                                    }}
                                >
                                    <Each of={list()} key={(p: ModelProvider) => p.id}>
                                        {(p, i) => <ProviderRow p={p} first={() => i() === 0} />}
                                    </Each>
                                    <If when={providers().length > 0 && list().length === 0}>
                                        <View
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: S.md,
                                                padding: S.lg,
                                            }}
                                        >
                                            <Text
                                                style={{ flex: 1, fontSize: T.ui, color: C().fg3 }}
                                            >
                                                {query().trim()
                                                    ? `No provider matches “${query().trim()}”. A server of your own, such as Ollama or Azure, is an endpoint.`
                                                    : 'None signed in yet.'}
                                            </Text>
                                            <If when={query().trim()}>
                                                <Button
                                                    label="Add an endpoint"
                                                    onPress={() =>
                                                        openEndpoint(
                                                            endpointNamed(query()),
                                                            chooseModelIfNone,
                                                        )
                                                    }
                                                />
                                            </If>
                                        </View>
                                    </If>
                                    <If when={providers().length === 0}>
                                        <Text
                                            style={{
                                                fontSize: T.ui,
                                                color: C().fg3,
                                                padding: S.lg,
                                            }}
                                        >
                                            Asking sedge for its providers…
                                        </Text>
                                    </If>
                                </View>
                            </View>
                        </View>
                    </Scroll>
                }
            >
                <View style={{ flex: 1, alignItems: 'center', padding: S.lg }}>
                    <View style={{ width: '100%', maxWidth: z(796), flex: 1, minHeight: 0 }}>
                        <LocalModels />
                    </View>
                </View>
            </If>
        </View>
    );
}
