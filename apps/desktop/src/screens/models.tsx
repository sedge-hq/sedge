// Models: sedge's default model (Change…), the chat's, and every provider pi knows (the daemon's
// ModelProviders), searchable, with how many models each has and whether you're signed in. Signing
// in runs in the daemon, as the TUI's /login does (StartModelSignIn streams the steps: a page to
// open, a device code, a key to type, a choice; AnswerModelSignIn answers them), so the app and
// the terminal share one set of logins. Sign out is SignOutModel; a key from the environment stays.
import { Clipboard, Image, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { markSource, providerMark } from '../brand';
import { Icon } from '../glyphs';
import { pickModel, pickThinking, THINKING_WORDS } from '../pickers';
import { openExternal } from '../run';
import { daemon, models, pi, refreshSettings } from '../store';
import { Popup } from '../popup';
import { C, R, S, SEDGE, SEDGE_DIM, T, z } from '../theme';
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
const query = signal('');
const onlySignedIn = signal(false);
const note = signal<{ text: string; tone: 'ok' | 'error' } | null>(null);

export async function loadProviders() {
    providers.set(await daemon.call<ModelProvider[]>('ModelProviders').catch(() => providers()));
}
export const signedIn = (p: ModelProvider) => !!p.signedIn;

/** A running sign-in: what it has shown and what it asks now. */
type Flow = {
    provider: ModelProvider;
    method: Method;
    streamId: string | null;
    notices: Notice[];
    questions: Array<{ id: string; question: Question }>;
    done: boolean;
    error: string | null;
};
export const flow = signal<Flow | null>(null);
const answer = signal('');

const messageOf = (e: unknown) =>
    (
        /"message":"((?:[^"\\]|\\.)*)"/.exec(String(e))?.[1] ?? String(e).replace(/^Error: /, '')
    ).replace(/\\"/g, '"');

export function startSignIn(provider: ModelProvider, method: Method) {
    answer.set('');
    flow.set({
        provider,
        method,
        streamId: null,
        notices: [],
        questions: [],
        done: false,
        error: null,
    });
    const update = (f: (x: Flow) => Flow) => flow() && flow.set(f(flow()!));
    void daemon
        .stream<Step>(
            'StartModelSignIn',
            { provider: provider.id, method: method.type },
            (steps) => {
                for (const step of steps)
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
            },
            (id) => update((x) => ({ ...x, streamId: id })),
        )
        .then(
            () => (
                update((x) => ({ ...x, done: true })),
                void loadProviders(),
                void refreshSettings()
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

const methodLabel = (m: Method) =>
    m.label ??
    (m.type === 'api_key' ? 'API key…' : m.subscription ? 'Sign in with your plan' : 'Sign in');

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
                            {p().name.slice(0, 1)}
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
                        {p().name}
                    </Text>
                    <If when={p().signedIn}>
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: z(3),
                                paddingHorizontal: S.xs + 2,
                                height: z(18),
                                borderRadius: z(9),
                                backgroundColor: SEDGE_DIM,
                            }}
                        >
                            <Icon name="check" size={10} color={SEDGE} />
                            <Text style={{ fontSize: z(10.5), color: SEDGE }}>
                                {p().signedIn?.source
                                    ? `Key from ${p().signedIn!.source}`
                                    : 'Signed in'}
                            </Text>
                        </View>
                    </If>
                </View>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg3,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {[
                        p().models ? `${p().models} models` : '',
                        p().methods.length
                            ? p()
                                  .methods.map((m) =>
                                      m.type === 'api_key'
                                          ? 'API key'
                                          : m.subscription
                                            ? 'your plan'
                                            : 'account',
                                  )
                                  .join(' or ')
                            : 'key from the environment only',
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </Text>
            </View>
            <If
                when={p().signedIn}
                else={
                    <View style={{ flexDirection: 'row', gap: S.sm, flexShrink: 0 }}>
                        <Each of={p().methods}>
                            {(m) => (
                                <RowAction
                                    label={methodLabel(m())}
                                    onPress={() => startSignIn(p(), m())}
                                />
                            )}
                        </Each>
                    </View>
                }
            >
                <If when={!p().signedIn?.source} else={<Muted>From the environment</Muted>}>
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
                                    {x.instructions ??
                                        "Sign in on the provider's page, then come back."}
                                </Text>
                                <View style={{ alignSelf: 'flex-start' }}>
                                    <Button
                                        label="Open the sign-in page"
                                        tone="primary"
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
                        <Text style={{ fontSize: T.ui, color: C().fg }}>{question.message}</Text>
                        <View style={{ flexDirection: 'row', gap: S.sm }}>
                            <Input
                                autoFocus
                                masked={question.type === 'secret'}
                                value={answer()}
                                onChange={({ value }) => answer.set(value)}
                                onSubmit={() => answer().trim() && reply(id, answer().trim())}
                                submitBehavior="submit"
                                placeholder={
                                    question.placeholder ??
                                    (question.type === 'manual_code'
                                        ? 'Paste the code or the address it sent you to'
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

/** The sign-in sheet: the steps the daemon streams, as they come. */
/** The Models page's sign-in: the panel over a scrim (onboarding shows the same panel in place). */
export function SignInSheet() {
    return (
        <Popup
            label={`Sign in to ${flow()!.provider.name}`}
            onClose={closeSignIn}
            width={480}
            top={90}
            backdropCloses={false}
            // The panel is its own card (onboarding shows it in place).
            style={{ borderWidth: 0, backgroundColor: 'transparent', boxShadow: 'none' }}
        >
            <SignInPanel width="100%" />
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
    return (
        <View
            style={{
                width: props.width,
                borderRadius: z(14),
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
                    ? `Signed in to ${f().provider.name}`
                    : `${f().provider.name}: ${methodLabel(f().method).replace(/…$/, '')}`}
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
                        borderColor: 'rgba(229,83,75,0.5)',
                        backgroundColor: 'rgba(229,83,75,0.08)',
                    }}
                >
                    <Text style={{ fontSize: T.meta, color: '#e5534b', userSelect: 'text' }}>
                        {f().error ?? ''}
                    </Text>
                </View>
            </If>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                <If when={f().error}>
                    <Button
                        label="Try again"
                        onPress={() => startSignIn(f().provider, f().method)}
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

const split = (setting: string | null | undefined) => {
    if (!setting) return { id: null, level: null };
    const at = setting.lastIndexOf(':');
    const level = at > 0 ? setting.slice(at + 1) : '';
    return ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(level)
        ? { id: setting.slice(0, at), level }
        : { id: setting, level: null };
};
const nameOf = (id: string | null) =>
    id ? (models()?.available.find((m) => m.id === id)?.name ?? id.split('/').pop()!) : '—';

export function Models() {
    void refreshSettings();
    void loadProviders();
    const list = () => {
        const q = query().trim().toLowerCase();
        return providers()
            .filter(
                (p) =>
                    (!q || `${p.name} ${p.id}`.toLowerCase().includes(q)) &&
                    (!onlySignedIn() || signedIn(p)),
            )
            .sort((a, b) => Number(signedIn(b)) - Number(signedIn(a)));
    };
    const daemonSetting = () => split(models()?.daemon);
    const setDefault = (model: string | null) =>
        void daemon
            .call('SetModel', { agent: null, connection: null, model })
            .then(refreshSettings, (e) => note.set({ text: messageOf(e), tone: 'error' }));
    return (
        <View style={{ flex: 1 }}>
            <Header title="Models" />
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
                                        style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}
                                    >
                                        sedge's default model
                                    </Text>
                                    <Text
                                        style={{ fontSize: T.meta, color: C().fg2 }}
                                    >{`${nameOf(daemonSetting().id)} · ${(THINKING_WORDS[daemonSetting().level ?? ''] ?? 'default').split(':')[0]!.toLowerCase()} thinking. Agents, signals and channels use it unless they have their own.`}</Text>
                                </View>
                                <Button
                                    label="Change…"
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
                                        style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}
                                    >
                                        Chats in this window
                                    </Text>
                                    <Text
                                        style={{ fontSize: T.meta, color: C().fg2 }}
                                    >{`${pi.modelName()}. Change it for one chat from the composer.`}</Text>
                                </View>
                                <Button
                                    label="Change…"
                                    onPress={() =>
                                        pickModel(
                                            pi.models().map((m) => `${m.provider}/${m.id}`),
                                            pi.model(),
                                            (id) => {
                                                if (!id) return;
                                                const [provider, ...rest] = id.split('/');
                                                void pi
                                                    .setModel(provider!, rest.join('/'))
                                                    .catch((e) => pi.fail('switch the model', e));
                                            },
                                        )
                                    }
                                />
                            </View>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                            <Text
                                style={{
                                    flex: 1,
                                    fontSize: T.title,
                                    fontWeight: '600',
                                    color: C().fg,
                                }}
                            >
                                Providers
                            </Text>
                            <Text
                                style={{ fontSize: T.meta, color: C().fg3 }}
                            >{`${providers().filter(signedIn).length} of ${providers().length} signed in`}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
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
                                    color: note()?.tone === 'error' ? '#e5534b' : SEDGE,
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
                                <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.lg }}>
                                    {query().trim()
                                        ? `No provider matches “${query().trim()}”.`
                                        : 'None signed in yet.'}
                                </Text>
                            </If>
                            <If when={providers().length === 0}>
                                <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.lg }}>
                                    Asking sedge for its providers…
                                </Text>
                            </If>
                        </View>
                    </View>
                </View>
            </Scroll>
        </View>
    );
}
