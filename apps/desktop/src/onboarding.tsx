// First run. Choosing an idea only prepares a draft. Accounts, local downloads and
// background work are independent, so the app remains usable while any of them load.
import { computed, effect, Image, Scroll, signal, Text, View, windowSize } from 'nsh';
import { Button as Press, Input } from 'nsh/base';
import { FIRST_STEPS } from '../../../packages/core/src/starters';
import { inProgress, machineLine } from '../../../packages/protocol/src/local-words';
import logo from '../assets/tray-colour.png';
import { kindChoices } from './official-kinds';
import { chooseKind } from './screens/connect-form';
import { chooseOption } from './modelpicker';
import { Icon } from './glyphs';
import { loginSupported, origin, originWords, setStartAtLogin } from './lifecycle';
import { prefs, setPref, words } from './prefs';
import { sedgeRun } from './run';
import { byFamiliarity, FEATURED, providerMatches, providerName } from './provider-words';
import {
    chooseModelIfNone,
    chooseSedgeModel,
    currentSedgeModel,
    closeSignIn,
    flow,
    loadProviders,
    ProviderRow,
    providers,
    providersLoaded,
    signedIn,
    SignInPanel,
    type ModelProvider,
} from './screens/models';
import {
    checkLocalFit,
    finding,
    LocalModels,
    LocalRecommendation,
    localInfo,
    localPick,
    openFinder,
} from './screens/local-models';
import { openEndpoint } from './screens/endpoints';
import { showToast } from './chatmeta';
import { loadConfig, savingApproval } from './user-config';
import { ApprovalRows } from './approval-choice';
import { daemon, kinds, models, refreshSettings, status } from './store';
import { actionColor, C, R, S, T, z } from './theme';
import { Button, focusRing, Muted } from './ui';

export const onboardingOpen = signal(false);
export const onboardingStep = signal(0);
const STEPS = ['Choose a model', 'Background work', 'Your first chat'];
const MODEL = 0;
const BACKGROUND = 1;
const CHAT = 2;
const appVersion = signal<string | null>(null);
const atLogin = signal<boolean | null>(null);
const wantsLogin = () => atLogin() ?? prefs().startAtLogin ?? true;
const useWhich = signal<'running' | 'app'>('running');
const wide = () => windowSize().width >= z(850);
const short = () => windowSize().height < z(664);
const paired = () => windowSize().width >= z(564);

function Steps() {
    return (
        <View
            style={{
                gap: S.xl,
                flexDirection: wide() ? 'column' : 'row',
                alignItems: wide() ? 'flex-start' : 'center',
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <Image src={logo} style={{ width: z(26), height: z(26) }} />
                <Text style={{ fontSize: z(21), fontWeight: '700', color: C().fg }}>sedge</Text>
            </View>
            <If
                when={wide()}
                else={<Muted>{`Step ${onboardingStep() + 1} of ${STEPS.length}`}</Muted>}
            >
                <View style={{ gap: S.lg, paddingTop: S.lg }}>
                    {STEPS.map((label, i) => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                            <View
                                style={{
                                    width: z(23),
                                    height: z(23),
                                    borderRadius: R.round(z(23)),
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    backgroundColor:
                                        i <= onboardingStep() ? actionColor() : C().selected,
                                }}
                            >
                                <If
                                    when={i < onboardingStep()}
                                    else={
                                        <Text
                                            style={{
                                                fontWeight: '600',
                                                fontSize: T.meta,
                                                color:
                                                    i === onboardingStep() ? C().onAccent : C().fg2,
                                            }}
                                        >
                                            {String(i + 1)}
                                        </Text>
                                    }
                                >
                                    <Icon name="check" size={13} color={C().onAccent} />
                                </If>
                            </View>
                            <Text
                                style={{
                                    fontSize: T.body,
                                    fontWeight: i === onboardingStep() ? '600' : '400',
                                    color: i === onboardingStep() ? C().fg : C().fg2,
                                }}
                            >
                                {label}
                            </Text>
                        </View>
                    ))}
                </View>
            </If>
        </View>
    );
}

function FirstChat(props: { open: (draft: string) => void }) {
    const card = (step: (typeof FIRST_STEPS)[number]) => {
        const compact = () => short() || !paired();
        return (
            <Press
                onPress={() => props.open(step.prompt)}
                accessibilityLabel={step.title}
                accessibilityHint="Open an editable draft. Nothing is sent."
                focusVisibleStyle={focusRing()}
                hoverStyle={{ backgroundColor: C().hover }}
                style={{
                    ...(paired() ? { flex: 1 } : {}),
                    minWidth: 0,
                    gap: compact() ? S.xs : S.md,
                    padding: compact() ? S.md : S.lg,
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.md,
                    backgroundColor: C().raised,
                }}
            >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <View
                        style={{
                            width: compact() ? z(20) : z(34),
                            height: compact() ? z(20) : z(34),
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: R.md,
                            backgroundColor: compact() ? 'transparent' : C().sunken,
                        }}
                    >
                        <Icon name={step.icon} size={compact() ? 16 : 19} color={C().fg} />
                    </View>
                    <Text
                        style={{
                            flex: 1,
                            fontSize: compact() ? T.body : T.title,
                            fontWeight: '600',
                            color: C().fg,
                        }}
                    >
                        {step.title}
                    </Text>
                    <Icon name="chevronRight" size={15} color={C().fg3} />
                </View>
                <Text
                    style={{
                        fontSize: compact() ? T.ui : T.body,
                        lineHeight: z(compact() ? 16 : 20),
                        color: C().fg2,
                    }}
                >
                    {step.detail}
                </Text>
            </Press>
        );
    };
    return (
        <View style={{ gap: short() ? S.sm : S.md, width: '100%' }}>
            <Title
                text="What would you like to try?"
                sub="Pick an idea to open a draft. You can edit it before you send it."
            />
            {[0, 2].map((i) => (
                <View
                    style={{
                        flexDirection: paired() ? 'row' : 'column',
                        gap: short() ? S.sm : S.md,
                    }}
                >
                    {card(FIRST_STEPS[i]!)}
                    {card(FIRST_STEPS[i + 1]!)}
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
            accessibilityLabel={props.title}
            accessibilityHint={props.detail}
            accessibilityState={{ checked: props.on() }}
            focusVisibleStyle={focusRing()}
            onPress={() => props.set(!props.on())}
            style={{
                flexDirection: 'row',
                gap: S.md,
                alignItems: 'center',
                paddingHorizontal: S.md,
                paddingVertical: short() ? S.sm : S.md,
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
                <If when={!short()}>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.detail}</Text>
                </If>
            </View>
            <View
                style={{
                    width: z(34),
                    height: z(20),
                    borderRadius: R.round(z(20)),
                    padding: z(2),
                    backgroundColor: props.on() ? actionColor() : C().selected,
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
            accessibilityLabel={props.title}
            accessibilityState={{ selected: props.on() }}
            focusVisibleStyle={focusRing()}
            onPress={props.pick}
            style={{
                flexDirection: 'row',
                gap: S.md,
                alignItems: 'flex-start',
                padding: S.md,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: props.on() ? actionColor() : C().border,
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
                    borderColor: props.on() ? actionColor() : C().fg3,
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

const Title = (props: { text: string; sub?: string }) => (
    <View style={{ gap: S.xs, width: '100%' }}>
        <Text style={{ fontSize: z(22), fontWeight: '700', color: C().fg }}>{props.text}</Text>
        <If when={!!props.sub}>
            <Text style={{ fontSize: T.body, lineHeight: z(21), color: C().fg2 }}>
                {props.sub ?? ''}
            </Text>
        </If>
    </View>
);

function Running() {
    const other = () => origin() === 'command' || origin() === 'launchd';
    const manage = signal(false);
    const using = () =>
        useWhich() === 'app'
            ? 'The desktop app will handle background work.'
            : origin() === 'launchd'
              ? 'Sedge already starts when you log in.'
              : 'Sedge is already running from your terminal.';
    return (
        <View style={{ gap: short() ? S.sm : S.md, width: '100%' }}>
            <Title
                text="Keep things running"
                sub={
                    short()
                        ? undefined
                        : 'Keep watching for changes and handling scheduled tasks while this window is closed.'
                }
            />
            <If when={other()}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.md,
                        paddingHorizontal: S.md,
                        paddingVertical: S.sm,
                        backgroundColor: C().sunken,
                        borderRadius: R.md,
                    }}
                >
                    <View style={{ flex: 1, gap: S.xs }}>
                        <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                            {using()}
                        </Text>
                        <If when={!short()}>
                            <Muted>Your chats, memory and settings are shared.</Muted>
                        </If>
                    </View>
                    <Button
                        label={manage() ? 'Done' : 'Change'}
                        onPress={() => manage.set(!manage())}
                    />
                </View>
                <If when={manage()}>
                    <Choice
                        title={`Keep using the current service (${status()?.info.version ?? '?'})`}
                        detail={
                            origin() === 'launchd'
                                ? 'It starts when you log in.'
                                : 'The service you started in the terminal stays in control.'
                        }
                        on={() => useWhich() === 'running'}
                        pick={() => useWhich.set('running')}
                    />
                    <Choice
                        title={`Switch to the app’s service (${appVersion() ?? '?'})`}
                        detail="The current service finishes its work before the app takes over."
                        on={() => useWhich() === 'app'}
                        pick={() => useWhich.set('app')}
                    />
                </If>
            </If>
            <If when={loginSupported() && (!other() || useWhich() === 'app')}>
                <Toggle
                    title="Start sedge when you log in"
                    detail="Resume scheduled tasks after you sign in to this computer."
                    on={wantsLogin}
                    set={(on) => atLogin.set(on)}
                />
            </If>
            <Toggle
                title="Keep running when you quit the app"
                detail="Keep watching for changes after the window closes."
                on={() => !prefs().quitStopsSedge}
                set={(on) => setPref('quitStopsSedge', !on)}
            />
        </View>
    );
}

const allProviders = signal(false);
const search = signal('');
const activeDownload = () => localInfo()?.downloads.find(inProgress);
export const modelChosen = () => !!currentSedgeModel() || !!activeDownload();

function SignIn() {
    effect(() => {
        checkLocalFit();
    });
    return (
        <If
            when={flow()}
            else={
                <If when={finding()} else={<Providers />}>
                    <View style={{ gap: S.md, width: '100%' }}>
                        <Title
                            text="Chat on this computer"
                            sub="Download once and chat offline. The speed is an estimate. You can finish setup during the download."
                        />
                        <If when={!!localInfo()}>
                            <Muted>{localInfo() ? machineLine(localInfo()!) : ''}</Muted>
                        </If>
                        <LocalModels compact />
                    </View>
                </If>
            }
        >
            <SignInPanel width="100%" onDone={chooseModelIfNone} />
        </If>
    );
}

function Providers() {
    const shown = computed(() =>
        providers()
            .filter(
                (p) =>
                    providerMatches(p, search()) &&
                    (allProviders() || search().trim() || signedIn(p) || FEATURED.includes(p.id)),
            )
            .sort((a, b) => Number(signedIn(b)) - Number(signedIn(a)) || byFamiliarity(a, b))
            .slice(
                0,
                allProviders() || search().trim()
                    ? undefined
                    : short() && models()?.available.length
                      ? 2
                      : short() || models()?.available.length
                        ? 3
                        : 5,
            ),
    );
    const connected = computed(() => providers().filter(signedIn));
    return (
        <View style={{ gap: S.md, width: '100%' }}>
            <Title
                text="Choose a model"
                sub={
                    connected().length
                        ? connected().length === 1
                            ? `Use ${providerName(connected()[0]!)} or choose another provider for new tasks.`
                            : 'Choose the model sedge uses for new tasks.'
                        : 'Use an account you already have or choose later. The provider receives your messages and may charge for usage.'
                }
            />
            <If when={!!models()?.available.length}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.md,
                        padding: S.md,
                        borderRadius: R.md,
                        backgroundColor: C().sunken,
                    }}
                >
                    <Icon name="brain" size={18} color={C().fg2} />
                    <View style={{ flex: 1, gap: z(2) }}>
                        <Text style={{ fontSize: T.meta, color: C().fg2 }}>Default model</Text>
                        <Text style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}>
                            {currentSedgeModel()?.name ?? 'Choose a model to get started'}
                        </Text>
                    </View>
                    <Button
                        label={currentSedgeModel() ? 'Change' : 'Choose model'}
                        tone={currentSedgeModel() ? 'plain' : 'primary'}
                        onPress={chooseSedgeModel}
                    />
                </View>
            </If>
            <If
                when={providersLoaded()}
                else={
                    <View style={{ gap: S.md, alignItems: 'flex-start', paddingVertical: S.lg }}>
                        <Muted>
                            {origin() === 'failed'
                                ? originWords()
                                : 'Getting your sign-in options ready…'}
                        </Muted>
                        <Button label="Try again" onPress={() => void loadProviders()} />
                    </View>
                }
            >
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
                            gap: S.sm,
                            paddingHorizontal: S.md,
                            height: z(40),
                            borderBottomWidth: 1,
                            borderColor: C().border,
                        }}
                    >
                        <Icon name="search" size={15} color={C().fg2} />
                        <Input
                            value={search()}
                            onChange={({ value }) => search.set(value)}
                            accessibilityLabel="Find a provider"
                            placeholder="Find a provider by name"
                            style={{
                                flex: 1,
                                fontSize: T.body,
                                padding: 0,
                                borderWidth: 0,
                                color: C().fg,
                                placeholderColor: C().fg2,
                                backgroundColor: 'transparent',
                            }}
                        />
                        <If when={!!search()}>
                            <Button label="Clear" onPress={() => search.set('')} />
                        </If>
                    </View>
                    <Scroll
                        style={{
                            maxHeight: search().trim() || allProviders() ? z(272) : undefined,
                        }}
                    >
                        <Each of={shown()} key={(p: ModelProvider) => p.id}>
                            {(p, i) => <ProviderRow p={p} first={() => i() === 0} />}
                        </Each>
                        <If when={!shown().length}>
                            <View style={{ padding: S.lg }}>
                                <Muted>No providers found. Try another name or add a server.</Muted>
                            </View>
                        </If>
                    </Scroll>
                </View>
                <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
                    <If when={!search().trim()}>
                        <Button
                            label={
                                allProviders()
                                    ? 'Show featured'
                                    : `All ${providers().length} providers`
                            }
                            onPress={() => allProviders.set(!allProviders())}
                        />
                    </If>
                    <Button
                        label="Add a server"
                        tooltip="Use an OpenAI-compatible endpoint, such as Ollama or your company’s server"
                        onPress={() => openEndpoint(undefined, chooseModelIfNone)}
                    />
                </View>
            </If>
            <If
                when={!!activeDownload()}
                else={
                    <If
                        when={
                            !!localPick() &&
                            !localInfo()?.models.length &&
                            !localInfo()?.downloads.length &&
                            !search().trim()
                        }
                    >
                        <LocalRecommendation />
                    </If>
                }
            >
                <Button
                    label={`View download · ${activeDownload()?.name ?? ''}`}
                    onPress={() => openFinder()}
                />
            </If>
        </View>
    );
}

const channel = signal('');
const channels = () => kindChoices('channel', kinds());
const chosenChannel = () => channels().find((k) => k.name === channel());

// A messaging service is optional. Leave the chat visible, and only install or open
// its connection form when the person explicitly asks.
const pendingChannel = signal<ReturnType<typeof chosenChannel>>(undefined);
export function ChannelReminder() {
    const dismiss = () => pendingChannel.set(undefined);
    return (
        <If when={!!pendingChannel()}>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    padding: S.md,
                    backgroundColor: C().raised,
                }}
            >
                <Text style={{ flex: 1, fontSize: T.ui, color: C().fg2 }}>
                    Get updates outside sedge
                </Text>
                <Button label="Later" onPress={dismiss} />
                <Button
                    label={`Connect ${pendingChannel()?.title ?? ''}`}
                    onPress={() => {
                        const request = pendingChannel();
                        dismiss();
                        if (request) void chooseKind(request, 'channel');
                    }}
                />
            </View>
        </If>
    );
}

function Reach() {
    effect(() => {
        if (daemon.status() === 'connected') void loadConfig();
    });
    return (
        <View style={{ gap: short() ? S.sm : S.md, width: '100%' }}>
            <Running />
            <ApprovalRows />
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.md,
                    paddingHorizontal: S.md,
                    paddingVertical: short() ? S.xs : S.md,
                    borderRadius: R.md,
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                }}
            >
                <View style={{ flex: 1, gap: S.xs }}>
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        Where should updates go?
                    </Text>
                    <If when={!short() || !!chosenChannel()}>
                        <Muted>
                            {chosenChannel()
                                ? `You’ll connect ${chosenChannel()!.title} after setup.`
                                : 'Use the inbox here or connect a messaging app.'}
                        </Muted>
                    </If>
                </View>
                <Button
                    label={chosenChannel()?.title ?? 'Inbox only'}
                    menu
                    onPress={() =>
                        chooseOption(
                            'Where to get updates',
                            [
                                {
                                    label: 'Inbox only',
                                    value: '',
                                    detail: 'Read updates in sedge.',
                                },
                                ...channels().map((k) => ({
                                    value: k.name,
                                    label: k.title,
                                    detail: k.summary,
                                })),
                            ],
                            channel(),
                            (name) => channel.set(name),
                        )
                    }
                />
            </View>
            <If when={!short()}>
                <Muted>You can change these choices later in Settings and Connectors.</Muted>
            </If>
        </View>
    );
}

export function Onboarding(props: { startChat: (text: string) => void }) {
    finding.set(false);
    search.set('');
    channel.set('');
    useWhich.set('running');
    atLogin.set(null);
    allProviders.set(false);
    void loadProviders();
    void refreshSettings();
    if (!appVersion())
        void sedgeRun(['--version'], 30_000).then(
            (r) => appVersion.set(/\d+\.\d+\.\d+[^\s]*/.exec(r.stdout + r.stderr)?.[0] ?? null),
            () => undefined,
        );
    const step = onboardingStep;
    const finish = (draft: string) => {
        const reach = chosenChannel();
        setPref('onboarded', true);
        const other = origin() === 'command' || origin() === 'launchd';
        const replace = other && useWhich() === 'app';
        if (replace || (!other && loginSupported() && wantsLogin() !== !!prefs().startAtLogin))
            void setStartAtLogin(loginSupported() && wantsLogin(), replace).catch((e) =>
                showToast(`Couldn’t change start at login. ${String(e)}`),
            );
        onboardingOpen.set(false);
        step.set(0);
        finding.set(false);
        pendingChannel.set(reach);
        props.startChat(draft);
    };
    const nested = () => step() === MODEL && (!!flow() || finding());
    const back = () => {
        if (step() === MODEL && flow()) return closeSignIn();
        if (step() === MODEL && finding()) return finding.set(false);
        step.set(Math.max(0, step() - 1));
    };
    const next = () => {
        if (step() === CHAT) return finish('');
        if (step() === BACKGROUND && savingApproval()) return;
        if (step() === MODEL) finding.set(false);
        step.set(step() + 1);
    };
    const body = () =>
        Math.max(
            z(84),
            Math.min(
                z(524),
                windowSize().height - z(short() ? (wide() ? 99 : 140) : wide() ? 155 : 189),
            ),
        );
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
                paddingTop: z(24),
            }}
        >
            <View
                desktop={{ windowDrag: true }}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: z(42) }}
            />
            <View
                style={{
                    width: Math.min(windowSize().width - z(40), z(wide() ? 936 : 620)),
                    flexDirection: wide() ? 'row' : 'column',
                    gap: wide() ? S.xxl : short() ? S.sm : S.lg,
                }}
            >
                <View
                    style={{
                        width: wide() ? z(235) : '100%',
                        gap: S.lg,
                        paddingRight: wide() ? S.xl : 0,
                        paddingTop: wide() ? S.xs : 0,
                        borderRightWidth: wide() ? 1 : 0,
                        borderColor: C().border,
                    }}
                >
                    <Steps />
                    <If when={wide() && body() > z(355)}>
                        <View style={{ flex: 1 }} />
                        <View style={{ gap: S.sm, paddingBottom: S.sm }}>
                            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                                Your workspace
                            </Text>
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    lineHeight: z(19),
                                    color: C().fg2,
                                    numberOfLines: 6,
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {`Your chats, memory and settings live on ${words.computer}.`}
                            </Text>
                        </View>
                    </If>
                </View>
                <View
                    style={{
                        ...(wide() ? { flex: 1 } : { width: '100%' as const }),
                        gap: short() ? S.sm : S.lg,
                        minWidth: 0,
                    }}
                >
                    {() => {
                        const n = step();
                        return (
                            <Scroll style={{ height: body() }}>
                                <View style={{ padding: S.xs }}>
                                    {n === MODEL ? (
                                        <SignIn />
                                    ) : n === BACKGROUND ? (
                                        <Reach />
                                    ) : (
                                        <FirstChat open={finish} />
                                    )}
                                </View>
                            </Scroll>
                        );
                    }}
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.sm,
                            paddingTop: short() ? S.sm : S.lg,
                            borderTopWidth: 1,
                            borderColor: C().border,
                        }}
                    >
                        <If when={step() > MODEL || nested()}>
                            <Button
                                label={nested() ? 'Providers' : 'Back'}
                                icon="chevronLeft"
                                onPress={back}
                            />
                        </If>
                        <View style={{ flex: 1 }} />
                        <If when={step() !== MODEL || !flow()}>
                            <Button
                                label={
                                    step() === CHAT
                                        ? 'Start with a blank chat'
                                        : step() === MODEL && !modelChosen()
                                          ? 'Choose later'
                                          : 'Continue'
                                }
                                tone={step() === MODEL && !modelChosen() ? 'plain' : 'primary'}
                                disabled={step() === BACKGROUND && savingApproval()}
                                onPress={next}
                            />
                        </If>
                    </View>
                </View>
            </View>
        </View>
    );
}
