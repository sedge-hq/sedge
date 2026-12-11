// Settings, laid out as a desktop app's: its own left nav with "Search settings" on top, and on
// the right one group per section, each setting a bold title, a plain sentence saying what it
// does, and its control on the right. Searching shows every match, under its section's name.
// Reads come from the daemon (Status, Models, Stats, Accounts, ReadConfig); writes go through
// SetModel and UpdateConfig, or the app's own prefs for what is the app's.
import { Configuration } from './configuration';
import { effect, Scroll, setColorScheme, setTheme, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon, type IconName } from '../glyphs';
import { iconStyle } from '../icons';
import { chooseOption } from '../modelpicker';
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
import { key, prefs, setPref, words } from '../prefs';
import { screen } from '../shell';
import {
    accounts,
    agents,
    connections,
    daemon,
    models,
    pi,
    refreshSettings,
    stats,
    status,
} from '../store';
import { C, R, S, SEDGE, T, z, zoom, ZOOMS } from '../theme';
import { Header, Muted, RowAction } from '../ui';
import { showToast } from '../chatmeta';
import { messageOf } from '../daemon';
import { setZoom } from '../zoom';
import { accountUses, addAccount, permissionPoints, signOut, signOutMessage } from '../accounts';
import { byFamiliarity, providerLine, providerName } from '../provider-words';
import { openEndpoint } from './endpoints';
import {
    chooseModelIfNone,
    loadProviders,
    providers,
    startSignIn,
    type ModelProvider,
} from './models';
import {
    daemonWords,
    originWords,
    restartNow,
    setStartAtLogin,
    startNow,
    stopNow,
} from '../lifecycle';
import { onboardingOpen, onboardingStep } from '../onboarding';
import { askPermission, permission } from '../notices';
import { appVersion, checkForUpdates, updatable, updateState } from '../updates';
import { checkFailedWords, type UpdateAnswer, updatesItself, updateWords } from '../update-words';
import { config as app } from '../config';
import { openAgent } from './agent';

export const scheme = signal<'system' | 'light' | 'dark'>('system');
export const accent = signal('sedge');
/** The section shown; the dev command file sets it for screenshots. */
export const settingsSection = signal('Chat');
export const settingsQuery = signal('');
const query = settingsQuery;

const ACCENTS: Record<string, { light: string; dark: string }> = {
    sedge: { light: '#2f9a3f', dark: SEDGE },
    green: { light: '#16a34a', dark: '#22c55e' },
    blue: { light: '#2563eb', dark: '#3b82f6' },
    violet: { light: '#7c3aed', dark: '#8b5cf6' },
    orange: { light: '#ea580c', dark: '#f97316' },
};

export function applyAppearance() {
    setColorScheme(scheme());
    const a = ACCENTS[accent()]!;
    setTheme({
        cssVars: {
            light: { primary: a.light, ring: a.light },
            dark: { primary: a.dark, ring: a.dark },
        },
    });
}

/** `provider/model:level` → its parts, as the daemon's splitModel reads it. */
const split = (setting: string | null | undefined) => {
    if (!setting) return { id: null, level: null };
    const at = setting.lastIndexOf(':');
    const level = at > 0 ? setting.slice(at + 1) : '';
    return ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(level)
        ? { id: setting.slice(0, at), level }
        : { id: setting, level: null };
};
const nameOf = (id: string | null) =>
    id
        ? (models()?.available.find((m) => m.id === id)?.name ?? id.split('/').pop()!)
        : "sedge's default";

export const config = signal<Record<string, any>>({});
export const loadConfig = () =>
    void daemon.call<{ config: Record<string, any> }>('ReadConfig').then(
        (r) => config.set(r.config),
        () => undefined,
    );
const update = signal('');
/** The background card's action under way (its buttons wait for it). */
const busy = signal<'start' | 'restart' | 'stop' | null>(null);
const act = (what: 'start' | 'restart' | 'stop', run: () => Promise<unknown>) => {
    busy.set(what);
    void run().finally(() => setTimeout(() => busy.set(null), what === 'start' ? 0 : 3000));
};

export function Switch(props: {
    on: () => boolean;
    onChange: (on: boolean) => void;
    disabled?: boolean;
}) {
    return (
        <View
            role="switch"
            onPress={() => !props.disabled && props.onChange(!props.on())}
            style={{
                width: z(34),
                height: z(20),
                borderRadius: R.round(z(20)),
                padding: z(2),
                backgroundColor: props.on() ? SEDGE : C().selected,
                alignItems: props.on() ? 'flex-end' : 'flex-start',
                opacity: props.disabled ? 0.45 : 1,
            }}
        >
            <View
                style={{
                    width: z(16),
                    height: z(16),
                    borderRadius: R.round(z(16)),
                    backgroundColor: '#fff',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                }}
            />
        </View>
    );
}

/** A choice of a few, side by side; the chosen one raised. */
export function Segmented<V extends string>(props: {
    options: Array<[V, string]>;
    value: () => V;
    onChange: (v: V) => void;
}) {
    return (
        <View
            style={{
                flexDirection: 'row',
                padding: z(2),
                borderRadius: R.sm,
                backgroundColor: C().sunken,
                borderWidth: 1,
                borderColor: C().border,
            }}
        >
            {props.options.map(([v, label]) => (
                <View
                    role="button"
                    onPress={() => props.onChange(v)}
                    style={{
                        paddingHorizontal: S.sm + 2,
                        height: z(24),
                        justifyContent: 'center',
                        borderRadius: R.xs,
                        backgroundColor: props.value() === v ? C().raised : 'transparent',
                        boxShadow: props.value() === v ? '0 1px 2px rgba(0,0,0,0.2)' : 'none',
                    }}
                >
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: props.value() === v ? C().fg : C().fg2,
                            fontWeight: props.value() === v ? '600' : '400',
                        }}
                    >
                        {label}
                    </Text>
                </View>
            ))}
        </View>
    );
}

/** One of two or three, each with a line saying what happens: for choices that need explaining. */
function Radio<V extends string>(props: {
    options: Array<[V, string, string]>;
    value: () => V;
    onChange: (v: V) => void;
}) {
    return (
        <View style={{ gap: S.sm, marginTop: S.xs }}>
            {props.options.map(([v, label, detail]) => (
                <View
                    role="radio"
                    onPress={() => props.onChange(v)}
                    style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-start' }}
                >
                    <View
                        style={{
                            width: z(16),
                            height: z(16),
                            borderRadius: R.round(z(16)),
                            marginTop: z(1),
                            borderWidth: props.value() === v ? z(5) : 1,
                            borderColor: props.value() === v ? SEDGE : C().fg3,
                        }}
                    />
                    <View style={{ flex: 1, gap: z(1) }}>
                        <Text style={{ fontSize: T.ui, color: C().fg }}>{label}</Text>
                        <Text style={{ fontSize: T.meta, color: C().fg2 }}>{detail}</Text>
                    </View>
                </View>
            ))}
        </View>
    );
}

export type Setting = {
    section: string;
    group?: string;
    title: string;
    detail: string;
    control?: () => any;
    below?: () => any;
    keywords?: string;
    /** Shown only for a search: one of many you could add. */
    searchOnly?: boolean;
};

const SECTIONS: Array<[string, IconName]> = [
    ['Chat', 'chat'],
    ['Appearance', 'palette'],
    ['Models', 'brain'],
    ['Permissions', 'shield'],
    ['Usage and limits', 'gauge'],
    ['Notifications', 'inbox'],
    ['Accounts', 'agent'],
    // config.json, all of it: in Settings, not a page of its own (screens/configuration.tsx).
    ['Advanced', 'sliders'],
    ['sedge in the background', 'terminal'],
];

/** Settings, at Advanced: where config.json is edited, every setting of it. */
export const openConfiguration = () => (settingsSection.set('Advanced'), screen.set('settings'));

/** What failed in Settings, as a toast: not a notice in the chat behind it, nor nowhere. */
const failed = (e: unknown) => showToast(`Couldn't change that: ${messageOf(e)}`);
const pickPiModel = () => pickChatModel(pi.models(), pickModel, failed);

function modelSetting(
    section: string,
    title: string,
    detail: string,
    setting: () => string | null | undefined,
    target: { agent: string | null; connection: string | null },
): Setting {
    const set = (model: string | null) =>
        void daemon
            .call('SetModel', { ...target, model })
            .then(refreshSettings)
            .catch(failed);
    return {
        section,
        title,
        detail,
        keywords: 'model thinking',
        control: () => (
            <View style={{ flexDirection: 'row', gap: S.sm }}>
                <RowAction
                    label={`${nameOf(split(setting()).id)} ▾`}
                    onPress={() =>
                        pickModel(
                            (models()?.available ?? []).map((m) => m.id),
                            split(setting()).id,
                            (id) =>
                                set(
                                    id
                                        ? `${id}${split(setting()).level ? `:${split(setting()).level}` : ''}`
                                        : null,
                                ),
                            true,
                        )
                    }
                />
                <RowAction
                    label={`${(THINKING_WORDS[split(setting()).level ?? ''] ?? 'Default thinking').split(':')[0]} ▾`}
                    onPress={() => {
                        const { id } = split(setting() ?? models()?.daemon);
                        if (id)
                            pickThinking(split(setting()).level, (level) => set(`${id}:${level}`));
                    }}
                />
            </View>
        ),
    };
}

/** How an AI model provider is signed in: "Subscription", "API key from ANTHROPIC_API_KEY". */
function howSignedIn(p: ModelProvider): string {
    const how = p.signedIn!;
    if (how.type === 'api_key') {
        if (!how.source) return 'API key';
        // "configured API key" already says what it is; an environment variable needs saying.
        return /key/i.test(how.source)
            ? how.source.charAt(0).toUpperCase() + how.source.slice(1)
            : `API key from ${how.source}`;
    }
    const subscription = p.methods.some((m) => m.type === 'oauth' && m.subscription);
    return subscription ? 'Subscription' : 'Signed in with your account';
}

/** Add an AI model provider…: pick one not signed in, then how (if it has several ways), then sign in. */
/** The notifications block of sedge's settings, changed key by key (UpdateConfig merges it). */
const notifications = () =>
    (config().notifications ?? {}) as {
        enabled?: boolean;
        system?: 'auto' | 'always' | 'never';
        kinds?: Partial<Record<NoticeKind, boolean>>;
        terminal?: boolean;
    };
type NoticeKind = 'message' | 'approval' | 'finished' | 'goal' | 'problem';
const setNotifications = (change: Record<string, unknown>) =>
    void daemon
        .call('UpdateConfig', { changes: { notifications: change } })
        .then(loadConfig, failed);

const KINDS: Array<[NoticeKind, string, string]> = [
    ['approval', 'Approvals', 'A tool call waits for your answer.'],
    ['message', 'Messages', 'An agent wrote to you and no channel delivered it.'],
    ['finished', 'Finished work', 'Background work you started (from Terminal, a timer) is done.'],
    ['goal', 'Goals', 'A goal was met, or is blocked until you do something.'],
    [
        'problem',
        'Problems',
        'A connection ended or keeps failing, an account was signed out, work paused for the budget.',
    ],
];

function notificationSettings(): Setting[] {
    const n = notifications();
    const on = n.enabled !== false;
    return [
        {
            section: 'Notifications',
            title: 'Notifications',
            detail: 'Pop-ups for what needs you: approvals, messages, finished work, goals and problems.',
            keywords: 'notify alert pop-up',
            control: () => (
                <Switch
                    on={() => notifications().enabled !== false}
                    onChange={(v) => setNotifications({ enabled: v })}
                />
            ),
        },
        {
            section: 'Notifications',
            title: 'Where they pop up',
            detail:
                (n.system ?? 'auto') === 'auto'
                    ? `From this app while it runs (its window open or in ${words.tray}); from sedge itself when it doesn't.`
                    : n.system === 'always'
                      ? 'From sedge itself, always: the app shows none of its own.'
                      : 'Only from this app, while it runs; never from sedge itself.',
            keywords: 'notify system os pop-up',
            control: () => (
                <Segmented
                    options={[
                        ['auto', 'Automatic'],
                        ['always', 'sedge'],
                        ['never', 'This app'],
                    ]}
                    value={() => notifications().system ?? 'auto'}
                    onChange={(v) => setNotifications({ system: v })}
                />
            ),
        },
        ...KINDS.map(([kind, title, detail]) => ({
            section: 'Notifications',
            group: 'What pops up',
            title,
            detail,
            keywords: `notify ${kind}`,
            control: () => (
                <Switch
                    disabled={!on}
                    on={() => notifications().kinds?.[kind] !== false}
                    onChange={(v) => setNotifications({ kinds: { [kind]: v } })}
                />
            ),
        })),
        {
            section: 'Notifications',
            group: 'Elsewhere',
            title: 'In Terminal',
            detail: "sedge's chat in Terminal notifies you too (for what nothing else pops up).",
            keywords: 'notify terminal tui',
            control: () => (
                <Switch
                    disabled={!on}
                    on={() => notifications().terminal !== false}
                    onChange={(v) => setNotifications({ terminal: v })}
                />
            ),
        },
        {
            section: 'Notifications',
            group: 'Elsewhere',
            title: words.Computer,
            detail:
                // The docs' screenshots come from a dev build, which can't notify: they show a release's.
                permission() === 'granted' || app.screenshots
                    ? 'The app may show notifications.'
                    : permission() === 'denied'
                      ? 'Notifications are off for Sedge in System Settings › Notifications.'
                      : permission() === 'unavailable'
                        ? "This build of the app can't show notifications (a development build isn't a signed app)."
                        : 'The app asks before its first notification.',
            keywords: 'notify permission allow system settings',
            control:
                permission() === 'default'
                    ? () => <RowAction label="Allow" onPress={() => void askPermission()} />
                    : undefined,
        },
        ...agents()
            .filter((a) => a.name !== 'main')
            .map((a) => ({
                section: 'Notifications',
                group: 'Agents',
                title: a.name,
                detail: 'Its own settings override these, key by key, on its page.',
                keywords: `notify agent ${a.name}`,
                control: () => <RowAction label="Open" onPress={() => openAgent(a.name)} />,
            })),
    ];
}

/** Servers you add yourself, by the names people know them by (screens/endpoints.tsx has each). */
const ENDPOINT_KINDS = [
    'Ollama',
    'LM Studio',
    'llama.cpp',
    'Unsloth',
    'vLLM',
    'Azure OpenAI',
    'Microsoft Foundry',
];

const MODE_WORDS: Record<string, string> = { ask: 'Ask me', auto: 'Auto', yolo: 'YOLO' };

/** A model's name as the lists have it, from `provider/model`. */
const nameOfModel = (id: string | undefined) =>
    id
        ? ([...(models()?.available ?? []), ...(models()?.decision ?? [])].find((m) => m.id === id)
              ?.name ?? id.split('/').pop())
        : undefined;

/** The judge: a decision model, or any chat model, or the cheap one triage uses. */
function chooseJudge() {
    const decision = models()?.decision ?? [];
    chooseOption(
        'The model that judges in auto mode',
        [
            { value: '', label: 'The cheap one', detail: 'The model sedge triages with.' },
            ...decision.map((m) => ({
                value: m.id,
                label: m.name,
                detail: `Decision model · ${m.id}`,
            })),
            ...(models()?.available ?? []).map((m) => ({
                value: m.id,
                label: m.name,
                detail: m.id,
            })),
        ],
        config().judgeModel ?? '',
        (judgeModel) =>
            void daemon
                .call('UpdateConfig', { changes: { judgeModel: judgeModel || null } })
                .then(loadConfig, failed),
    );
}

export function addModelProvider() {
    const open = providers()
        .filter((p) => !p.signedIn)
        .sort(byFamiliarity);
    chooseOption(
        'Add an AI model provider',
        [
            ...open.map((p) => ({
                value: p.id,
                label: providerName(p),
                detail: providerLine(p),
            })),
            ...ENDPOINT_KINDS.map((name) => ({
                value: `endpoint:${name}`,
                label: name,
                detail: `Your own server · ${/azure|foundry/i.test(name) ? 'a key or your Microsoft account' : 'on this computer or your network'}`,
            })),
            {
                value: 'endpoint:',
                label: 'Another endpoint',
                detail: "Any server that speaks OpenAI's API",
            },
        ],
        null,
        (id) => {
            if (id.startsWith('endpoint:'))
                return openEndpoint(id.slice('endpoint:'.length) || undefined, chooseModelIfNone);
            const p = open.find((x) => x.id === id);
            if (p) signInTo(p);
        },
    );
}

/** Signs in to a provider: at once with its one way, or after asking which. */
function signInTo(p: ModelProvider) {
    // Its key is nothing without the address of your resource.
    if (p.id === 'azure') return openEndpoint('Azure OpenAI', chooseModelIfNone);
    if (p.methods.length === 1) return startSignIn(p, p.methods[0]!);
    setTimeout(
        () =>
            chooseOption(
                `Sign in to ${providerName(p)}`,
                p.methods.map((m) => ({
                    value: m.name,
                    label:
                        m.type === 'api_key'
                            ? 'API key'
                            : m.subscription
                              ? `Your ${providerName(p)} plan`
                              : 'Your account',
                    detail:
                        m.type === 'api_key'
                            ? 'Paste a key from the provider'
                            : 'Sign in in your browser',
                })),
                null,
                (name) => {
                    const m = p.methods.find((x) => x.name === name);
                    if (m) startSignIn(p, m);
                },
            ),
        0,
    );
}

function settings(): Setting[] {
    const bash = (config().permissions?.bash as string | undefined) ?? 'ask';
    const limits = (config().limits ?? {}) as Record<string, number | undefined>;
    const today = stats()?.today;
    return [
        // Chat
        {
            section: 'Chat',
            title: 'While sedge is working, Enter…',
            detail: `What ${words.enter === '↩' ? 'Return' : 'Enter'} does when you send a message mid-answer. ${key('mod+enter')} does the other one.`,
            keywords: 'queue steer enter return send busy',
            below: () => (
                <Radio
                    options={[
                        [
                            'queue',
                            'Queues your message for after this turn',
                            "sedge finishes what it's doing, then reads your message as the next turn.",
                        ],
                        [
                            'steer',
                            'Steers the current turn',
                            'sedge reads your message as soon as its current step ends, and changes course.',
                        ],
                    ]}
                    value={() => prefs().enterWhileBusy ?? 'queue'}
                    onChange={(v) => setPref('enterWhileBusy', v)}
                />
            ),
        },
        // Appearance
        {
            section: 'Appearance',
            title: 'Theme',
            detail: 'Light, dark, or whatever your system uses.',
            keywords: 'dark light mode',
            control: () => (
                <Segmented
                    options={[
                        ['system', 'System'],
                        ['light', 'Light'],
                        ['dark', 'Dark'],
                    ]}
                    value={scheme}
                    onChange={(s) => (scheme.set(s), applyAppearance())}
                />
            ),
        },
        {
            section: 'Appearance',
            title: 'Text size',
            detail: `Scales the whole window. ${key('mod+plus')} and ${key('mod+minus')} step it, ${key('mod+0')} resets.`,
            keywords: 'zoom font',
            control: () => (
                <Segmented
                    options={ZOOMS.filter((l) => l >= 0.9 && l <= 1.4).map(
                        (l) => [String(l), `${Math.round(l * 100)}%`] as [string, string],
                    )}
                    value={() => String(zoom())}
                    onChange={(v) => setZoom(Number(v))}
                />
            ),
        },
        {
            section: 'Appearance',
            title: 'Accent colour',
            detail: 'Buttons, focus rings and your messages.',
            control: () => (
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                    {Object.keys(ACCENTS).map((a) => (
                        <View
                            role="button"
                            accessibilityLabel={a}
                            onPress={() => (accent.set(a), applyAppearance())}
                            style={{
                                width: z(20),
                                height: z(20),
                                borderRadius: R.round(z(20)),
                                backgroundColor: ACCENTS[a]!.dark,
                                borderWidth: accent() === a ? z(2) : 0,
                                borderColor: C().fg,
                            }}
                        />
                    ))}
                </View>
            ),
        },
        {
            section: 'Appearance',
            title: 'Terminal cursor',
            detail: `How the cursor looks in the terminal (${key('ctrl+`')}).`,
            keywords: 'caret beam block underline shell',
            control: () => (
                <Segmented
                    options={[
                        ['block', 'Block'],
                        ['bar', 'Bar'],
                        ['underline', 'Underline'],
                    ]}
                    value={() => prefs().terminalCursor ?? 'block'}
                    onChange={(v) => setPref('terminalCursor', v)}
                />
            ),
        },
        {
            section: 'Appearance',
            title: 'Blinking terminal cursor',
            detail: 'Off: the cursor stays still.',
            keywords: 'caret blink terminal shell',
            control: () => (
                <Switch
                    on={() => prefs().terminalBlink ?? true}
                    onChange={(on) => setPref('terminalBlink', on)}
                />
            ),
        },
        {
            section: 'Appearance',
            title: 'App icon',
            detail: words.iconPlaces,
            keywords: 'dock menu bar tray taskbar notification area',
            control: () => (
                <Segmented
                    options={[
                        ['colour', 'Colour'],
                        ['mono', 'Mono'],
                        ['theme', 'Light or dark'],
                    ]}
                    value={iconStyle}
                    onChange={(v) => iconStyle.set(v)}
                />
            ),
        },
        // Models
        // What you meet first: what a new chat starts on, then sedge's own default.
        {
            section: 'Models',
            title: 'Model for new chats',
            detail: `What a new chat starts on, here and in the terminal. Change one chat from its composer.${differsFromSedge(chatDefault(), models()?.daemon) ? " Not the same as sedge's default model." : ''}`,
            keywords: 'model thinking default chat',
            // Read where they're shown, not once: the default loads after the row is drawn.
            control: () => {
                const level = () => chatDefault().thinking;
                return (
                    <View style={{ flexDirection: 'row', gap: S.sm }}>
                        <If when={differsFromSedge(chatDefault(), models()?.daemon)}>
                            <RowAction
                                label="Use sedge's"
                                onPress={() => void useSedgeDefault(models()?.daemon).catch(failed)}
                            />
                        </If>
                        <RowAction
                            label={`${modelName(chatDefault().model, pi.models())} ▾`}
                            onPress={pickPiModel}
                        />
                        <RowAction
                            label={`${(THINKING_WORDS[level() ?? ''] ?? 'Default thinking').split(':')[0]} ▾`}
                            onPress={() =>
                                pickThinking(
                                    level(),
                                    (l) => void setChatDefault({ thinking: l }).catch(failed),
                                )
                            }
                        />
                    </View>
                );
            },
        },
        modelSetting(
            'Models',
            "sedge's default model",
            "What sedge's agents use unless one has its own. Signals and channels can have their own too.",
            () => models()?.daemon,
            { agent: null, connection: null },
        ),
        ...agents()
            .filter((a) => a.name !== 'main')
            .map((a) =>
                modelSetting(
                    'Models',
                    a.name,
                    a.purpose || 'An agent of yours.',
                    () => models()?.agents[a.name],
                    { agent: a.name, connection: null },
                ),
            ),
        ...connections().map((c) =>
            modelSetting(
                'Models',
                c.name,
                `A ${c.type === 'signal' ? 'signal' : 'channel'} (${c.kind}).`,
                () => models()?.connections[c.name],
                { agent: null, connection: c.name },
            ),
        ),
        {
            section: 'Models',
            title: 'Sign-ins and providers',
            detail: `${models()?.available.length ?? 0} models available from your sign-ins.`,
            keywords: 'login api key provider',
            control: () => <RowAction label="Open Models" onPress={() => screen.set('models')} />,
        },
        // Permissions
        {
            section: 'Permissions',
            title: 'When sedge would ask you',
            detail: {
                ask: 'It asks you, on a channel or here, before a step you set to ask first.',
                auto: "A judge model decides first, and asks you only when it isn't sure. Runs woken by outside content still ask you.",
                yolo: "It asks nobody: everything set to ask first just runs. What you set to never happen still doesn't.",
            }[(config().permissions?.mode ?? 'ask') as 'ask' | 'auto' | 'yolo'],
            keywords: 'yolo auto mode judge approve permission ask',
            control: () => (
                <RowAction
                    label={`${MODE_WORDS[config().permissions?.mode ?? 'ask']} ▾`}
                    onPress={() =>
                        chooseOption(
                            'When sedge would ask you',
                            [
                                {
                                    value: 'ask',
                                    label: 'Ask me',
                                    detail: 'You approve each one here or on a paired channel.',
                                },
                                {
                                    value: 'auto',
                                    label: 'Auto: a judge decides',
                                    detail: "A model you choose allows, refuses, or asks you when it isn't sure.",
                                },
                                {
                                    value: 'yolo',
                                    label: 'YOLO: never ask',
                                    detail: 'Everything runs. Only for a computer and accounts you can afford to lose.',
                                },
                            ],
                            config().permissions?.mode ?? 'ask',
                            (mode) =>
                                void daemon
                                    .call('UpdateConfig', { changes: { permissions: { mode } } })
                                    .then(loadConfig, failed),
                        )
                    }
                />
            ),
        },
        {
            section: 'Permissions',
            title: 'The judge',
            detail: `${nameOfModel(config().judgeModel ?? config().triageModel) ?? 'The cheap model sedge triages with'} decides in auto mode, for sedge and for chats set to auto. A decision model (Jev, Microsoft Decision, Gemini Decision) answers fastest.`,
            keywords: 'judge auto decision model jev microsoft gemini classifier',
            control: () => <RowAction label="Change" onPress={chooseJudge} />,
        },
        {
            section: 'Permissions',
            title: 'Your chats',
            detail: 'Whether a chat asks you before it runs a command, changes a file or uses another tool. Each chat can be told otherwise, below its message box.',
            keywords: 'ask first run freely approve permission bash shell',
            control: () => (
                <RowAction
                    label={`${{ ask: 'Ask first', auto: 'Auto', allow: 'Run freely' }[(config().permissions?.chat ?? 'allow') as 'ask' | 'auto' | 'allow']} ▾`}
                    onPress={() =>
                        chooseOption(
                            'When a chat wants to run a command or change a file',
                            [
                                {
                                    value: 'allow',
                                    label: 'Run freely',
                                    detail: 'Commands, file changes and other tools run without asking.',
                                },
                                {
                                    value: 'auto',
                                    label: 'Auto: a judge decides',
                                    detail: "sedge's judge allows or refuses each one, and asks you in the chat when it isn't sure.",
                                },
                                {
                                    value: 'ask',
                                    label: 'Ask first',
                                    detail: 'Each one waits in the chat for your yes. Reading files never asks.',
                                },
                            ],
                            config().permissions?.chat ?? 'allow',
                            (chat) =>
                                void daemon
                                    .call('UpdateConfig', { changes: { permissions: { chat } } })
                                    .then(loadConfig, failed),
                        )
                    }
                />
            ),
        },
        {
            section: 'Permissions',
            title: 'Shell commands',
            detail: `What happens when sedge wants to run a command on ${words.computer} while you aren't watching.`,
            keywords: 'bash approve ask allow deny',
            control: () => (
                <RowAction
                    label={`${{ ask: 'Ask first', allow: 'Run freely', deny: 'No shell' }[bash] ?? bash} ▾`}
                    onPress={() =>
                        chooseOption(
                            'When sedge wants to run a shell command',
                            [
                                {
                                    value: 'ask',
                                    label: 'Ask first',
                                    detail: 'The command waits until you approve it here or on a paired channel.',
                                },
                                {
                                    value: 'allow',
                                    label: 'Run freely',
                                    detail: 'Commands run without asking. Fine for a trusted folder; risky elsewhere.',
                                },
                                {
                                    value: 'deny',
                                    label: 'No shell',
                                    detail: "Runs nobody is watching can't use the shell at all.",
                                },
                            ],
                            bash,
                            (v) =>
                                void daemon
                                    .call('UpdateConfig', { changes: { permissions: { bash: v } } })
                                    .then(loadConfig, failed),
                        )
                    }
                />
            ),
        },
        {
            section: 'Permissions',
            title: 'Dreaming',
            detail: "Overnight, sedge tidies its memory: merges notes and drops what's stale.",
            keywords: 'memory night',
            control: () => (
                <Switch
                    on={() => config().dreaming !== false}
                    onChange={(on) =>
                        void daemon
                            .call('UpdateConfig', { changes: { dreaming: on } })
                            .then(loadConfig, failed)
                    }
                />
            ),
        },
        {
            section: 'Permissions',
            title: 'Everything else',
            detail: "Sandbox, folders and the rest of sedge's settings file, one field each.",
            keywords: 'config sandbox workspace',
            control: () => <RowAction label="Open Advanced" onPress={openConfiguration} />,
        },
        // Usage
        {
            section: 'Usage and limits',
            title: 'Today',
            detail: `${(today?.tokens ?? 0).toLocaleString()} tokens · $${(today?.cost ?? 0).toFixed(2)}${limits.dailyCost ? ` of $${limits.dailyCost} a day` : ', no daily limit'}.`,
            keywords: 'cost tokens',
        },
        {
            section: 'Usage and limits',
            title: 'Runs',
            detail: `${stats()?.runs ?? 0} since sedge started, ${stats()?.failed ?? 0} failed${stats()?.averageSeconds ? `, ${stats()!.averageSeconds!.toFixed(1)} s on average` : ''}.`,
        },
        {
            section: 'Usage and limits',
            title: 'Limits',
            detail: `${limits.runsPerHour ? `${limits.runsPerHour} runs an hour` : 'No hourly limit'} · ${limits.subagents ?? 'default'} subagents at once.`,
            control: () => <RowAction label="Change" onPress={openConfiguration} />,
        },
        ...notificationSettings(),
        // Accounts: the model providers first (what sedge and the chats think with), then the
        // services the features sign in to.
        ...providers()
            .filter((p) => p.signedIn)
            .map((p) => ({
                section: 'Accounts',
                group: 'Models',
                title: providerName(p),
                detail: `${howSignedIn(p)} · ${p.models} model${p.models === 1 ? '' : 's'}`,
                keywords: 'model provider sign in login key subscription',
                control: p.signedIn?.source
                    ? undefined
                    : () => (
                          <RowAction
                              label="Sign out"
                              onPress={() =>
                                  void daemon
                                      .call('SignOutModel', { provider: p.id })
                                      .then(loadProviders, () => undefined)
                              }
                          />
                      ),
            })),
        // Each one you could sign in to, for a search: "claude" finds Claude.
        ...providers()
            .filter((p) => !p.signedIn)
            .map((p) => ({
                section: 'Accounts',
                group: 'Models',
                title: providerName(p),
                detail: providerLine(p),
                keywords: `${p.id} ${p.name} model provider sign in`,
                searchOnly: true,
                control: () => (
                    <RowAction
                        label={p.methods.some((m) => m.type === 'oauth') ? 'Sign in' : 'API key'}
                        onPress={() => signInTo(p)}
                    />
                ),
            })),
        ...ENDPOINT_KINDS.map((name) => ({
            section: 'Accounts',
            group: 'Models',
            title: name,
            detail: "A server that speaks OpenAI's API",
            keywords: 'endpoint local server microsoft azure foundry openai compatible',
            searchOnly: true,
            control: () => (
                <RowAction label="Add" onPress={() => openEndpoint(name, chooseModelIfNone)} />
            ),
        })),
        {
            section: 'Accounts',
            group: 'Models',
            title: providers().some((p) => p.signedIn)
                ? 'Add an AI model provider'
                : 'No AI model provider yet',
            detail: 'sedge and your chats think with these. The same sign-ins as sedge in Terminal.',
            keywords: `model provider sign in login key subscription endpoint ${ENDPOINT_KINDS.join(' ')}`,
            control: () => (
                <RowAction label="Add an AI model provider" onPress={addModelProvider} />
            ),
        },
        ...accounts().map((a) => ({
            section: 'Accounts',
            group: 'Services',
            title: a.address ? `${a.title} · ${a.address}` : `${a.title} · ${a.name}`,
            detail: [
                accountUses(a).length
                    ? `Used by ${accountUses(a).join(', ')}`
                    : "Not used yet: name it in a channel or signal's sign-in setting",
                permissionPoints(a.scopes),
                a.problem ?? '',
                signOutMessage()[a.name] ? `Not signed out: ${signOutMessage()[a.name]}` : '',
            ]
                .filter(Boolean)
                .join('\n'),
            keywords: 'account service sign in google microsoft github slack oauth',
            control: () => (
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                    <RowAction
                        label="Sign in again"
                        onPress={() => addAccount({ name: a.name, provider: a.provider })}
                    />
                    <RowAction label="Sign out" tone="danger" onPress={() => void signOut(a)} />
                </View>
            ),
        })),
        {
            section: 'Accounts',
            group: 'Services',
            title: accounts().length ? 'Add a service account' : 'No service accounts yet',
            detail: 'Google, Microsoft and any OAuth 2.0 service your mail, calendar and other features sign in to. Sign in once; everything that uses the service shares it.',
            keywords: 'add account service sign in google microsoft github slack oauth custom',
            control: () => <RowAction label="Add a service account" onPress={() => addAccount()} />,
        },
        {
            section: 'Accounts',
            group: 'Services',
            title: 'Tokens',
            detail: 'Telegram, MQTT and other connections use a token you paste when connecting, in Connectors.',
            keywords: 'telegram mqtt token connection',
        },
        {
            section: 'sedge in the background',
            group: 'Updates',
            title: updatable() ? `Sedge ${appVersion()}` : 'Updates',
            detail: (() => {
                const u = updateState();
                if (!updatable())
                    return "This build doesn't update itself (a development build, or one without an update source).";
                if (u.at === 'checking') return 'Checking…';
                if (u.at === 'available') return `Sedge ${u.version} is out.`;
                if (u.at === 'current')
                    return `Up to date. The app updates the sedge inside it too.`;
                if (u.at === 'failed') return checkFailedWords(u.message);
                return 'The app updates itself and the sedge inside it.';
            })(),
            keywords: 'update version upgrade',
            control: () => (
                <RowAction
                    label="Check for Updates"
                    disabled={!updatable() || updateState().at === 'checking'}
                    onPress={() => void checkForUpdates(false)}
                />
            ),
        },
        {
            section: 'sedge in the background',
            group: 'Updates',
            title: 'Check automatically',
            detail: 'At launch and every six hours. Nothing installs without you saying so.',
            keywords: 'update automatic check',
            control: () => (
                <Switch
                    on={() => prefs().updateChecks !== false}
                    onChange={(on) => setPref('updateChecks', on)}
                />
            ),
        },
        // Background
        {
            section: 'sedge in the background',
            // One state for this card, the status dot and the overview (daemon-view.ts): live
            // details only while sedge answers, why it stopped when it doesn't, and Start then.
            title: daemonWords().title,
            detail: daemonWords().detail,
            keywords: 'daemon status version restart start stop',
            control: () => (
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                    <If when={daemonWords().actions.includes('start')}>
                        <RowAction
                            label={busy() === 'start' ? 'Starting…' : 'Start'}
                            disabled={!!busy()}
                            tooltip={busy() ? 'Already starting' : undefined}
                            onPress={() => act('start', startNow)}
                        />
                    </If>
                    <If when={daemonWords().actions.includes('restart')}>
                        <RowAction
                            label={busy() === 'restart' ? 'Restarting…' : 'Restart'}
                            disabled={!!busy()}
                            tooltip={busy() ? 'Already restarting' : undefined}
                            onPress={() => act('restart', restartNow)}
                        />
                    </If>
                    <If when={daemonWords().actions.includes('stop')}>
                        <RowAction
                            label={busy() === 'stop' ? 'Stopping…' : 'Stop'}
                            disabled={!!busy()}
                            tooltip={busy() ? 'Already stopping' : undefined}
                            onPress={() => act('stop', stopNow)}
                        />
                    </If>
                </View>
            ),
        },
        {
            section: 'sedge in the background',
            title: 'Where it comes from',
            detail: `${originWords()} The app and the sedge command share it: chats, agents, memory and channels.`,
            keywords: 'bundled cli terminal daemon',
        },
        {
            section: 'sedge in the background',
            title: 'Start sedge when you log in',
            detail: "So it's there after a restart, before you open this app.",
            keywords: 'login startup launchd',
            control: () => (
                <Switch
                    on={() => !!prefs().startAtLogin}
                    onChange={(on) => void setStartAtLogin(on).catch(() => undefined)}
                />
            ),
        },
        {
            section: 'sedge in the background',
            title: 'Welcome',
            detail: 'The first-run steps: sign in, pick a model, connect your phone.',
            keywords: 'onboarding setup',
            control: () => (
                <RowAction
                    label="Show again"
                    onPress={() => (onboardingStep.set(0), onboardingOpen.set(true))}
                />
            ),
        },
        {
            section: 'sedge in the background',
            title: 'Keep running after you quit',
            detail: 'On: channels, signals and timers keep working when this app is closed. Off: quitting the app stops sedge too.',
            keywords: 'quit background',
            control: () => (
                <Switch
                    on={() => !prefs().quitStopsSedge}
                    onChange={(on) => setPref('quitStopsSedge', !on)}
                />
            ),
        },
        // Only for a sedge that came from the terminal: the app's own is in the Updates group.
        ...(status() && updatesItself(status()!.info.installMethod)
            ? [
                  {
                      section: 'sedge in the background',
                      title: "The sedge command's updates",
                      detail:
                          update() ||
                          'The sedge running came from the terminal and updates itself: it checks every six hours.',
                      keywords: 'update version upgrade cli terminal',
                      control: () => (
                          <RowAction
                              label="Check now"
                              onPress={() =>
                                  void daemon
                                      .call<UpdateAnswer>('CheckUpdate', { apply: false })
                                      .then(
                                          (found) => update.set(updateWords(found)),
                                          () => update.set("Couldn't check just now."),
                                      )
                              }
                          />
                      ),
                  },
              ]
            : []),
        {
            section: 'sedge in the background',
            title: 'The sedge command',
            detail: "sedge in Terminal talks to this same sedge: the same agents, memory and channels. Quitting one doesn't stop the other.",
            keywords: 'cli terminal',
        },
    ];
}

function SettingRow(props: { s: () => Setting; first: () => boolean }) {
    return (
        <View
            style={{
                paddingVertical: S.md,
                paddingHorizontal: S.lg,
                borderTopWidth: props.first() ? 0 : 1,
                borderColor: C().border,
                gap: S.xs,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.lg }}>
                <View style={{ flex: 1, gap: z(2) }}>
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        {props.s().title}
                    </Text>
                    <Text style={{ fontSize: T.meta, lineHeight: z(16), color: C().fg2 }}>
                        {props.s().detail}
                    </Text>
                </View>
                <If when={props.s().control}>{() => props.s().control!()}</If>
            </View>
            <If when={props.s().below}>{() => props.s().below!()}</If>
        </View>
    );
}

export function Group(props: { title?: string; items: () => Setting[] }) {
    return (
        <View style={{ gap: S.sm }}>
            <If when={props.title}>
                <Text
                    style={{
                        fontSize: T.meta,
                        fontWeight: '600',
                        color: C().fg3,
                        marginLeft: S.xs,
                    }}
                >
                    {props.title!}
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
                <Each of={props.items()} key={(s: Setting) => `${s.section}/${s.title}`}>
                    {(s, i) => <SettingRow s={s} first={() => i() === 0} />}
                </Each>
            </View>
        </View>
    );
}

export function Settings() {
    void loadChatDefault();
    void refreshSettings();
    void loadProviders();
    loadConfig();
    effect(() => (daemon.status() === 'connected' ? loadConfig() : undefined));
    const matches = () => {
        const q = query().trim().toLowerCase();
        return q
            ? settings().filter((s) =>
                  `${s.section} ${s.title} ${s.detail} ${s.keywords ?? ''}`
                      .toLowerCase()
                      .includes(q),
              )
            : [];
    };
    const sectionsMatching = () =>
        SECTIONS.map(([name]) => name).filter((name) => matches().some((s) => s.section === name));
    return (
        <View style={{ flex: 1 }}>
            <Header title="Settings" />
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <View
                    style={{
                        width: z(220),
                        borderRightWidth: 1,
                        borderColor: C().border,
                        padding: S.sm,
                        gap: z(2),
                    }}
                >
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.sm,
                            height: z(30),
                            paddingHorizontal: S.sm,
                            borderRadius: R.sm,
                            backgroundColor: C().sunken,
                            borderWidth: 1,
                            borderColor: C().border,
                            marginBottom: S.sm,
                        }}
                    >
                        <Icon name="search" size={13} color={C().fg3} />
                        <Input
                            value={query()}
                            onChange={({ value }) => query.set(value)}
                            placeholder="Search settings"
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
                    {SECTIONS.map(([name, icon]) => (
                        <View
                            role="button"
                            onPress={() => (query.set(''), settingsSection.set(name))}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: S.sm,
                                height: z(28),
                                paddingHorizontal: S.sm,
                                borderRadius: R.sm,
                                backgroundColor:
                                    !query() && settingsSection() === name
                                        ? C().selected
                                        : 'transparent',
                            }}
                        >
                            <Icon name={icon} size={14} color={C().fg2} />
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    color: C().fg,
                                    numberOfLines: 1,
                                    textOverflow: 'ellipsis',
                                    flexShrink: 1,
                                }}
                            >
                                {name.replace(/^sedge/, 'Sedge')}
                            </Text>
                        </View>
                    ))}
                </View>
                <If when={settingsSection() === 'Advanced' && !query().trim()}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <Configuration />
                    </View>
                </If>
                <Scroll
                    style={{
                        flex: 1,
                        display:
                            settingsSection() === 'Advanced' && !query().trim() ? 'none' : 'flex',
                    }}
                >
                    <View style={{ alignItems: 'center', padding: S.xl }}>
                        <View style={{ width: '100%', maxWidth: z(680), gap: S.xl }}>
                            <If
                                when={query().trim()}
                                else={
                                    <>
                                        <Text
                                            style={{
                                                fontSize: T.title,
                                                fontWeight: '600',
                                                color: C().fg,
                                            }}
                                        >
                                            {settingsSection().replace(/^sedge/, 'Sedge')}
                                        </Text>
                                        <Each
                                            of={[
                                                ...new Set(
                                                    settings()
                                                        .filter(
                                                            (s) => s.section === settingsSection(),
                                                        )
                                                        .map((s) => s.group ?? ''),
                                                ),
                                            ]}
                                        >
                                            {(g) => (
                                                <Group
                                                    title={g() || undefined}
                                                    items={() =>
                                                        settings().filter(
                                                            (s) =>
                                                                s.section === settingsSection() &&
                                                                !s.searchOnly &&
                                                                (s.group ?? '') === g(),
                                                        )
                                                    }
                                                />
                                            )}
                                        </Each>
                                    </>
                                }
                            >
                                <If when={matches().length === 0}>
                                    <Muted>{`Nothing matches “${query().trim()}”.`}</Muted>
                                </If>
                                <Each of={sectionsMatching()}>
                                    {(name) => (
                                        <Group
                                            title={name().replace(/^sedge/, 'Sedge')}
                                            items={() =>
                                                matches().filter((s) => s.section === name())
                                            }
                                        />
                                    )}
                                </Each>
                            </If>
                        </View>
                    </View>
                </Scroll>
            </View>
        </View>
    );
}
