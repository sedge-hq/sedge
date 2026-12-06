// First run, three steps, each asking something: how sedge runs (at login, after quitting, and
// which sedge when one is already running), signing in to an AI model provider and choosing sedge's
// model, and which channel to reach it on (only the kinds actually installed; skippable).
// Shown until finished; Settings can show it again.
import { Image, Scroll, signal, Text, View } from 'nsh';
import { kindMark, markSource } from './brand';
import { type KindChoice, kindChoices } from './official-kinds';
import { chooseKind } from './screens/connect-form';
import { Icon } from './glyphs';
import { loginSupported, origin, originWords, setStartAtLogin } from './lifecycle';
import { prefs, setPref, words } from './prefs';
import { sedgeRun } from './run';
import { byFamiliarity, FEATURED, providerName } from './provider-words';
import {
    chooseModelIfNone,
    chooseSedgeModel,
    flow,
    loadProviders,
    ProviderRow,
    providers,
    providersLoaded,
    signedIn,
    SignInPanel,
    type ModelProvider,
} from './screens/models';
import { finding, LocalModels, localInfo, openFinder } from './screens/local-models';
import { openEndpoint } from './screens/endpoints';
import { connectorsTab } from './screens/connectors';
import { screen } from './shell';
import { daemon, kinds, models, refreshSettings, status, type KindInfo } from './store';
import { C, R, S, SEDGE, T, z } from './theme';
import { Button, Muted } from './ui';
import { askPermission } from './notices';

export const onboardingOpen = signal(false);
export const onboardingStep = signal(0);
const STEPS = ['How sedge runs', 'Sign in and choose a model', 'Where to reach you'];
/** The app's own sedge version, to set beside one already running. */
const appVersion = signal<string | null>(null);
/** Which sedge to use when one is already running. */
const useWhich = signal<'running' | 'app'>('running');

function Steps() {
    return (
        <View style={{ flexDirection: 'row', gap: S.lg, alignItems: 'center' }}>
            {STEPS.map((label, i) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.xs + 2 }}>
                    <View
                        style={{
                            width: z(18),
                            height: z(18),
                            borderRadius: R.round(z(18)),
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: i < onboardingStep() ? SEDGE : 'transparent',
                            borderWidth: 1,
                            borderColor: i <= onboardingStep() ? SEDGE : C().fg3,
                        }}
                    >
                        <If
                            when={i < onboardingStep()}
                            else={
                                <Text
                                    style={{
                                        fontSize: z(10),
                                        color: i === onboardingStep() ? SEDGE : C().fg3,
                                    }}
                                >
                                    {String(i + 1)}
                                </Text>
                            }
                        >
                            <Icon name="check" size={10} color={C().onAccent} />
                        </If>
                    </View>
                    <Text
                        style={{
                            fontSize: T.meta,
                            fontWeight: i === onboardingStep() ? '600' : '400',
                            color: i === onboardingStep() ? C().fg : C().fg3,
                        }}
                    >
                        {label}
                    </Text>
                </View>
            ))}
        </View>
    );
}

function Toggle(props: {
    title: string;
    detail: string;
    on: () => boolean;
    set: (on: boolean) => void;
}) {
    return (
        <View
            role="switch"
            onPress={() => props.set(!props.on())}
            style={{
                flexDirection: 'row',
                gap: S.md,
                alignItems: 'center',
                padding: S.md,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().raised,
            }}
        >
            <View style={{ flex: 1, gap: z(2) }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {props.title}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.detail}</Text>
            </View>
            <View
                style={{
                    width: z(34),
                    height: z(20),
                    borderRadius: R.round(z(20)),
                    padding: z(2),
                    backgroundColor: props.on() ? SEDGE : C().selected,
                    alignItems: props.on() ? 'flex-end' : 'flex-start',
                }}
            >
                <View
                    style={{
                        width: z(16),
                        height: z(16),
                        borderRadius: R.round(z(16)),
                        backgroundColor: '#fff',
                    }}
                />
            </View>
        </View>
    );
}

function Choice(props: { title: string; detail: string; on: () => boolean; pick: () => void }) {
    return (
        <View
            role="radio"
            onPress={props.pick}
            style={{
                flexDirection: 'row',
                gap: S.md,
                alignItems: 'flex-start',
                padding: S.md,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: props.on() ? SEDGE : C().border,
                backgroundColor: C().raised,
            }}
        >
            <View
                style={{
                    width: z(16),
                    height: z(16),
                    borderRadius: R.round(z(16)),
                    marginTop: z(1),
                    borderWidth: props.on() ? z(5) : 1,
                    borderColor: props.on() ? SEDGE : C().fg3,
                }}
            />
            <View style={{ flex: 1, gap: z(2) }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {props.title}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.detail}</Text>
            </View>
        </View>
    );
}

const Title = (props: { text: string; sub: string }) => (
    <View style={{ gap: S.xs, width: '100%' }}>
        <Text style={{ fontSize: z(22), fontWeight: '700', color: C().fg }}>{props.text}</Text>
        <Text style={{ fontSize: T.body, lineHeight: z(21), color: C().fg2 }}>{props.sub}</Text>
    </View>
);

function Running() {
    const other = () => origin() === 'command' || origin() === 'launchd';
    return (
        <View style={{ gap: S.md, width: '100%' }}>
            <Title
                text="sedge runs in the background"
                sub="It answers on the channels you connect, watches your signals and does the jobs you hand it, asking before anything risky. It can only do that while it runs."
            />
            <If when={other()}>
                <Text
                    style={{ fontSize: T.meta, fontWeight: '600', color: C().fg2, marginTop: S.xs }}
                >
                    A sedge is already running
                </Text>
                <Choice
                    title={`Use the sedge already running (version ${status()?.info.version ?? '?'})`}
                    detail={
                        origin() === 'launchd'
                            ? 'It starts when you log in. The app and the sedge command share it.'
                            : 'You started it with the sedge command. The app and the command share it.'
                    }
                    on={() => useWhich() === 'running'}
                    pick={() => useWhich.set('running')}
                />
                <Choice
                    title={`Use the app's sedge (version ${appVersion() ?? '?'})`}
                    detail="The running one stops after its current job, and the one inside the app takes over, with the same chats, memory and settings."
                    on={() => useWhich() === 'app'}
                    pick={() => useWhich.set('app')}
                />
            </If>
            <If when={loginSupported}>
                <Toggle
                    title="Start sedge when you log in"
                    detail="So it's there after a restart, before you open this app."
                    on={() => prefs().startAtLogin ?? true}
                    set={(on) => setPref('startAtLogin', on)}
                />
            </If>
            <Toggle
                title="Keep running when you quit the app"
                detail="Quitting the app leaves sedge working."
                on={() => !prefs().quitStopsSedge}
                set={(on) => setPref('quitStopsSedge', !on)}
            />
            <Muted>
                {`Its chats, memory and settings stay on ${words.computer}. Nothing leaves it except what you send to your AI model provider and channels.`}
            </Muted>
        </View>
    );
}

/** Every provider, not just the featured ones (in place: nothing on this step leaves it). */
const allProviders = signal(false);
/** Or on its way: sedge uses a model that's being downloaded as soon as it's there. */
export const modelChosen = () => !!models()?.daemon || !!localInfo()?.downloads.length;

/**
 * A sign-in runs here, in the step, not over the app: the page to open, the code or the
 * questions, then on to choosing sedge's model.
 */
function SignIn() {
    return (
        <If
            when={flow()}
            else={
                <If when={finding()} else={<Providers />}>
                    <Local />
                </If>
            }
        >
            <View style={{ width: '100%', alignItems: 'center' }}>
                <SignInPanel width="100%" onDone={chooseModelIfNone} />
            </View>
        </If>
    );
}

/** Instead of signing in: a model that runs here. Closing the search goes back to the providers. */
function Local() {
    return (
        <View style={{ gap: S.md, width: '100%' }}>
            <Title
                text={`Run a model on ${words.computer}`}
                sub="Free, private, and it works without a connection. It's slower than the big ones and knows less. The download goes on while you finish setting up."
            />
            <LocalModels compact />
            <View style={{ alignSelf: 'flex-start' }}>
                <Button
                    label="Sign in to an AI model provider instead"
                    onPress={() => finding.set(false)}
                />
            </View>
        </View>
    );
}

function Providers() {
    const anySignedIn = () => providers().some(signedIn);
    const shown = () =>
        providers()
            .filter((p) => allProviders() || FEATURED.includes(p.id))
            .sort(byFamiliarity);
    return (
        <View style={{ gap: S.md, width: '100%' }}>
            <Title
                text="Sign in to an AI model provider"
                sub={
                    anySignedIn()
                        ? `You're signed in to ${providers()
                              .filter(signedIn)
                              .map(providerName)
                              .join(', ')}.`
                        : 'sedge needs one to think with. Use your account, or paste an API key.'
                }
            />
            <If
                when={providersLoaded()}
                else={
                    <View
                        style={{
                            padding: S.lg,
                            borderWidth: 1,
                            borderColor: C().border,
                            borderRadius: R.md,
                            backgroundColor: C().raised,
                        }}
                    >
                        <Muted>
                            {origin() === 'failed'
                                ? originWords()
                                : 'Starting sedge. The providers appear here in a moment.'}
                        </Muted>
                    </View>
                }
            >
                <Scroll
                    style={{
                        maxHeight: z(300),
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.md,
                        backgroundColor: C().raised,
                    }}
                >
                    <Each of={shown()} key={(p: ModelProvider) => p.id}>
                        {(p, i) => <ProviderRow p={p} first={() => i() === 0} />}
                    </Each>
                </Scroll>
            </If>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.md,
                    padding: S.md,
                    borderRadius: R.md,
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    opacity: models()?.available.length ? 1 : 0.55,
                }}
            >
                <Icon name="brain" size={18} color={C().fg2} />
                <View style={{ flex: 1, gap: z(2) }}>
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        sedge's model
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        {models()?.available.length
                            ? (models()?.available.find((m) => models()?.daemon?.startsWith(m.id))
                                  ?.name ??
                              models()?.daemon ??
                              'Not chosen yet')
                            : localInfo()?.downloads.length
                              ? `${localInfo()!.downloads[0]!.name} is on its way; sedge uses it once it's here.`
                              : 'Sign in first; its models appear here.'}
                    </Text>
                </View>
                <Button
                    label="Choose…"
                    disabled={!models()?.available.length}
                    onPress={chooseSedgeModel}
                />
            </View>
            <If when={providersLoaded()}>
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                    <If when={!allProviders()}>
                        <Button
                            label={`All ${providers().length} providers…`}
                            onPress={() => allProviders.set(true)}
                        />
                    </If>
                    <Button
                        label="Another endpoint…"
                        tooltip="A server that speaks OpenAI's API: your company's, Azure, Ollama"
                        onPress={() => openEndpoint(undefined, chooseModelIfNone)}
                    />
                    <Button
                        label={
                            localInfo()?.downloads.length
                                ? 'See the download…'
                                : `Run a model on ${words.computer}…`
                        }
                        onPress={() => openFinder()}
                    />
                </View>
            </If>
        </View>
    );
}

function Reach() {
    const channels = () => kindChoices('channel', kinds());
    return (
        <View style={{ gap: S.md, width: '100%' }}>
            <Title
                text="Where should sedge reach you?"
                sub="Connect a channel and sedge messages you there: answers, approvals, what happened while you were out. You can do this later in Connectors."
            />
            <Each of={channels()} key={(k: KindChoice<KindInfo>) => k.name}>
                {(k) => (
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.md,
                            padding: S.md,
                            borderRadius: R.md,
                            borderWidth: 1,
                            borderColor: C().border,
                            backgroundColor: C().raised,
                        }}
                    >
                        <Image
                            src={markSource(kindMark(k().name), C().fg)}
                            style={{ width: z(18), height: z(18) }}
                        />
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                                {k().title}
                            </Text>
                            <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                {k().summary.replace(/^./, (c) => c.toUpperCase())}
                            </Text>
                        </View>
                        <Button
                            label="Connect…"
                            onPress={() => (
                                finish(),
                                screen.set('channels'),
                                void chooseKind(k(), 'channel')
                            )}
                        />
                    </View>
                )}
            </Each>
            <Button
                label="Browse channels in Connectors…"
                onPress={() => (finish(), connectorsTab.set('Channels'), screen.set('connectors'))}
            />
        </View>
    );
}

function finish() {
    setPref('onboarded', true);
    // Now, not at launch: the user has just said how sedge reaches them.
    void askPermission();
    if (loginSupported) void setStartAtLogin(prefs().startAtLogin ?? true).catch(() => undefined);
    if (useWhich() === 'app' && (origin() === 'command' || origin() === 'launchd'))
        // The running sedge hands over to the app's: it stops after its current job, then the app starts its own.
        void daemon.call('Shutdown', { restart: false }).catch(() => undefined);
    onboardingOpen.set(false);
    onboardingStep.set(0);
    finding.set(false);
}

export function Onboarding() {
    // It starts on signing in, whatever was open on the Models page.
    finding.set(false);
    void loadProviders();
    void refreshSettings();
    if (!appVersion())
        void sedgeRun(['--version'], 30_000).then(
            (r) => appVersion.set(/\d+\.\d+\.\d+[^\s]*/.exec(r.stdout + r.stderr)?.[0] ?? null),
            () => undefined,
        );
    const last = () => onboardingStep() === STEPS.length - 1;
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: C().bg,
            }}
        >
            <View
                desktop={{ windowDrag: true }}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: z(52) }}
            />
            <View style={{ width: z(640), gap: S.xl, alignItems: 'center' }}>
                <Steps />
                <View style={{ width: '100%', minHeight: z(420), justifyContent: 'center' }}>
                    {() => {
                        switch (onboardingStep()) {
                            case 0:
                                return Running();
                            case 1:
                                return SignIn();
                            default:
                                return Reach();
                        }
                    }}
                </View>
                <View
                    style={{ flexDirection: 'row', width: '100%', alignItems: 'center', gap: S.sm }}
                >
                    <If when={onboardingStep() > 0}>
                        <Button
                            label="Back"
                            onPress={() => onboardingStep.set(onboardingStep() - 1)}
                        />
                    </If>
                    <View style={{ flex: 1 }} />
                    <If when={last()}>
                        <Button label="Skip for now" onPress={finish} />
                    </If>
                    {/* The model step: on once a model is chosen, or skipped explicitly. */}
                    <If when={onboardingStep() === 1 && !flow()}>
                        <If when={!modelChosen()}>
                            <Button
                                label="Skip for now"
                                onPress={() => onboardingStep.set(onboardingStep() + 1)}
                            />
                        </If>
                        <Button
                            label="Continue"
                            tone="primary"
                            disabled={!modelChosen()}
                            tooltip={
                                modelChosen()
                                    ? undefined
                                    : 'Choose sedge’s model first, or skip for now'
                            }
                            onPress={() => onboardingStep.set(onboardingStep() + 1)}
                        />
                    </If>
                    <If when={!last() && onboardingStep() !== 1}>
                        <Button
                            label="Continue"
                            tone="primary"
                            onPress={() => onboardingStep.set(onboardingStep() + 1)}
                        />
                    </If>
                </View>
            </View>
        </View>
    );
}
