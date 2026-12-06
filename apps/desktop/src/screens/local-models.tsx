// Models that run on this computer (Settings › Models, and the welcome): the ones here, the ones on their
// way, and finding more. The daemon does all of it (LocalModels, SearchLocalModels, DownloadLocalModel,
// PauseLocalModel, RemoveLocalModel), as it does for the terminal's /local-models; a download goes on
// when the app is closed. The models come from Hugging Face and llama.cpp runs them.
import { Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import {
    abilities,
    bytes,
    choiceOf,
    downloadLine,
    FIT,
    hitLine,
    machineLine,
    speedWords,
} from '../../../../packages/protocol/src/local-words';
import { Icon } from '../glyphs';
import { messageOf } from '../daemon';
import { chooseOption } from '../modelpicker';
import { openExternal } from '../run';
import { daemon, models, pi, refreshSettings } from '../store';
import { chatsSignedIn } from '../tabs';
import { C, R, S, SEDGE, SEDGE_DIM, T, z, DANGER } from '../theme';
import { Button, Muted } from '../ui';
import { words } from '../prefs';

type Fit = 'good' | 'tight' | 'slow' | 'no';
type Hit = {
    repo: string;
    name: string;
    by: string;
    params: number;
    context: number;
    downloads: number;
    tools: boolean;
    thinking: boolean;
    vision: boolean;
    choices: Array<{ quant: string; size: number; fit: Fit; speed: number }>;
    best: string;
};
type Here = {
    id: string;
    name: string;
    repo: string;
    quant: string;
    size: number;
    context: number;
    tools: boolean;
    thinking: boolean;
    vision: boolean;
    speed?: number;
};
type Download = {
    id: string;
    name: string;
    state: 'downloading' | 'checking' | 'paused' | 'failed';
    received: number;
    total: number;
    problem?: string;
};
type Info = {
    machine: { name: string; memory: number; fast: number; graphics: boolean };
    free: number;
    extra: number;
    models: Here[];
    downloads: Download[];
};

const RED = DANGER;
const PROVIDER = 'sedge-local';

export const localInfo = signal<Info | null>(null);
export const finding = signal(false);
const query = signal('');
/** What `hits` are for: '' is what's suggested. */
const asked = signal<string | null>(null);
const hits = signal<Hit[]>([]);
const looking = signal(false);
const problem = signal('');
/** The size picked for a model, when it isn't the usual one. */
const picked = signal<Record<string, string>>({});
const deleting = signal<string | null>(null);

/** Follows the downloads while there are any: whatever page is open, so a finished model is used. */
let following = false;
export async function loadLocalModels() {
    if (following) return;
    following = true;
    try {
        for (;;) {
            const before = localInfo();
            const next = await daemon.call<Info>('LocalModels');
            localInfo.set(next);
            const arrived = before
                ? next.models.filter((m) => !before.models.some((b) => b.id === m.id))
                : [];
            if (arrived.length > 0) await arrive(arrived[0]!);
            if (!next.downloads.some((d) => d.state === 'downloading' || d.state === 'checking'))
                break;
            await new Promise((done) => setTimeout(done, 1000));
        }
    } catch (e) {
        // sedge isn't there (yet): asked again when it is.
        console.warn(`local models: ${messageOf(e)}`);
    } finally {
        following = false;
    }
}
daemon.onConnect(() => void loadLocalModels());

/** A model just came: chats can pick it, and a sedge that had none thinks with it. */
async function arrive(model: Here) {
    await refreshSettings();
    if (models()?.daemon) await chatsSignedIn();
    else await useModel(model.id);
}

export async function useModel(id: string) {
    problem.set('');
    try {
        await daemon.call('SetModel', {
            agent: null,
            connection: null,
            model: `${PROVIDER}/${id}`,
        });
        await refreshSettings();
        await chatsSignedIn();
        // A chat nothing was said in yet thinks with it too.
        if (!pi.items().some((item) => item.kind === 'user')) await pi.setModel(PROVIDER, id);
    } catch (e) {
        problem.set(messageOf(e));
    }
}

const act = (tag: string, payload: unknown) =>
    daemon.call(tag, payload).then(
        () => loadLocalModels(),
        (e) => problem.set(messageOf(e)),
    );

let turn = 0;
async function look(text: string) {
    const mine = ++turn;
    looking.set(true);
    problem.set('');
    try {
        const found = await daemon.call<Hit[]>('SearchLocalModels', text ? { query: text } : {});
        if (mine !== turn) return;
        hits.set(found);
        asked.set(text);
    } catch (e) {
        if (mine === turn) problem.set(messageOf(e));
    } finally {
        if (mine === turn) looking.set(false);
    }
}

let typing: ReturnType<typeof setTimeout> | undefined;
function type(text: string) {
    query.set(text);
    clearTimeout(typing);
    typing = setTimeout(() => void look(text.trim()), 450);
}

/** Opens the search: on what suits this computer, or what's searched for already. */
export function openFinder(text = '') {
    finding.set(true);
    if (asked() === text && query() === text) return;
    query.set(text);
    void look(text);
}

const FIT_COLOR: Record<Fit, () => string> = {
    good: () => SEDGE,
    tight: () => '#d29922',
    slow: () => '#d29922',
    no: () => RED,
};

function FitPill(props: { fit: () => Fit }) {
    return (
        <View
            style={{
                height: z(20),
                paddingHorizontal: S.sm,
                borderRadius: R.round(z(20)),
                justifyContent: 'center',
                backgroundColor: props.fit() === 'good' ? SEDGE_DIM : C().sunken,
            }}
        >
            <Text style={{ fontSize: z(11), color: FIT_COLOR[props.fit()]() }}>
                {FIT[props.fit()]}
            </Text>
        </View>
    );
}

const row = (first: boolean) =>
    ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: S.md,
        paddingHorizontal: S.lg,
        paddingVertical: S.md,
        borderTopWidth: first ? 0 : 1,
        borderColor: C().border,
    }) as const;

const Name = (props: { text: () => string }) => (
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
        {props.text()}
    </Text>
);

function HereRow(props: { m: () => Here; first: () => boolean }) {
    const inUse = () => !!models()?.daemon?.startsWith(`${PROVIDER}/${props.m().id}`);
    const line = () =>
        [
            bytes(props.m().size),
            props.m().speed ? `${Math.round(props.m().speed!)} tokens a second` : '',
            abilities(props.m()).join(', '),
        ]
            .filter(Boolean)
            .join(' · ');
    return (
        <View style={row(props.first())}>
            <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                <Name text={() => props.m().name} />
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                    {deleting() === props.m().id
                        ? `Delete it from ${words.computer}? You can download it again.`
                        : line()}
                </Text>
            </View>
            <If
                when={deleting() === props.m().id}
                else={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                        <If
                            when={inUse()}
                            else={
                                <Button
                                    label="Use"
                                    tooltip="Make it sedge's default model"
                                    onPress={() => void useModel(props.m().id)}
                                />
                            }
                        >
                            <Text style={{ fontSize: T.meta, color: SEDGE }}>
                                sedge's default model
                            </Text>
                        </If>
                        <Button label="Delete…" onPress={() => deleting.set(props.m().id)} />
                    </View>
                }
            >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <Button label="Keep" onPress={() => deleting.set(null)} />
                    <Button
                        label="Delete"
                        tone="danger"
                        onPress={() => {
                            deleting.set(null);
                            void act('RemoveLocalModel', { id: props.m().id }).then(() =>
                                refreshSettings(),
                            );
                        }}
                    />
                </View>
            </If>
        </View>
    );
}

function DownloadRow(props: { d: () => Download; first: () => boolean }) {
    const going = () => props.d().state === 'downloading' || props.d().state === 'checking';
    const share = () => Math.min(1, props.d().received / Math.max(1, props.d().total));
    return (
        <View style={row(props.first())}>
            <View style={{ flex: 1, minWidth: 0, gap: z(6) }}>
                <Name text={() => props.d().name} />
                <View
                    style={{
                        height: z(4),
                        borderRadius: R.round(z(4)),
                        backgroundColor: C().selected,
                    }}
                >
                    <View
                        style={{
                            height: z(4),
                            borderRadius: R.round(z(4)),
                            width: `${Math.round(share() * 1000) / 10}%`,
                            backgroundColor: going() ? SEDGE : C().fg3,
                        }}
                    />
                </View>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: props.d().state === 'failed' ? RED : C().fg2,
                        userSelect: 'text',
                    }}
                >
                    {downloadLine(props.d())}
                </Text>
            </View>
            <If when={props.d().state !== 'checking'}>
                <Button
                    label={going() ? 'Pause' : props.d().state === 'failed' ? 'Try again' : 'Go on'}
                    onPress={() =>
                        void act('PauseLocalModel', { id: props.d().id, resume: !going() })
                    }
                />
            </If>
            <Button
                label="Cancel"
                tooltip="Deletes what was downloaded"
                onPress={() => void act('RemoveLocalModel', { id: props.d().id })}
            />
        </View>
    );
}

function HitRow(props: { h: () => Hit; first: () => boolean }) {
    const quant = () => picked()[props.h().repo] ?? props.h().best;
    const choice = () => choiceOf(props.h(), quant());
    const known = () =>
        localInfo()?.models.some((m) => m.repo === props.h().repo && m.quant === quant())
            ? 'Here'
            : localInfo()?.downloads.some((d) => d.name === props.h().name)
              ? 'On its way'
              : null;
    const sizes = () =>
        chooseOption(
            `${props.h().name}: how much to download`,
            props.h().choices.map((c) => ({
                value: c.quant,
                label: `${bytes(c.size)}${c.quant === props.h().best ? ' · the usual choice' : ''}`,
                detail: `${FIT[c.fit]}, ${speedWords(c.speed)} (${c.quant}). Smaller ones know a little less.`,
            })),
            quant(),
            (q) => picked.set({ ...picked(), [props.h().repo]: q }),
        );
    return (
        <View style={row(props.first())}>
            <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <Name text={() => props.h().name} />
                    <FitPill fit={() => choice().fit} />
                </View>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {hitLine(props.h(), quant())}
                </Text>
            </View>
            <If when={props.h().choices.length > 1 && !known()}>
                <Button label="Size…" onPress={sizes} />
            </If>
            <Button
                label={known() ?? 'Download'}
                disabled={!!known() || choice().fit === 'no'}
                tooltip={
                    choice().fit === 'no'
                        ? `It needs more memory than ${words.computer} has`
                        : undefined
                }
                onPress={() =>
                    void act('DownloadLocalModel', { repo: props.h().repo, quant: quant() })
                }
            />
        </View>
    );
}

const card = () =>
    ({
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.md,
        backgroundColor: C().raised,
    }) as const;

function Find(props: { tall: () => boolean }) {
    return (
        <View style={card()}>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    height: z(40),
                    paddingLeft: S.lg,
                    paddingRight: S.sm,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                }}
            >
                <Icon name="search" size={13} color={C().fg3} />
                <Input
                    value={query()}
                    onChange={({ value }) => type(value)}
                    onSubmit={() => void look(query().trim())}
                    submitBehavior="submit"
                    placeholder="Search models: qwen, gemma, coder…"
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
                <Button label="Close" onPress={() => finding.set(false)} />
            </View>
            <View style={{ paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.xs }}>
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                    {looking()
                        ? 'Looking on Hugging Face…'
                        : asked() === ''
                          ? `Suggested for ${words.computer}`
                          : asked() === null
                            ? ''
                            : hits().length
                              ? `For “${asked()}”`
                              : `Nothing for “${asked()}” that sedge can run.`}
                </Text>
            </View>
            <Scroll style={{ maxHeight: z(props.tall() ? 420 : 250) }}>
                <Each of={hits()} key={(h: Hit) => h.repo}>
                    {(h, i) => <HitRow h={h} first={() => i() === 0} />}
                </Each>
            </Scroll>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: S.lg,
                    paddingVertical: S.sm,
                    borderTopWidth: 1,
                    borderColor: C().border,
                }}
            >
                <Text style={{ flex: 1, fontSize: T.meta, color: C().fg3 }}>
                    {`${bytes(localInfo()?.free ?? 0)} free on ${words.computer}.${
                        localInfo()?.extra
                            ? ` The first one also brings llama.cpp, which runs them (${bytes(localInfo()!.extra)}).`
                            : ''
                    }`}
                </Text>
                <Button
                    label="Hugging Face"
                    tooltip="Where the models come from"
                    onPress={() => void openExternal('https://huggingface.co/models?library=gguf')}
                />
            </View>
        </View>
    );
}

/** The section on the Models page; in the welcome, `compact`, without its own title. */
export function LocalModels(props: { compact?: boolean }) {
    void loadLocalModels();
    const rows = () => (localInfo()?.downloads.length ?? 0) + (localInfo()?.models.length ?? 0);
    return (
        <View style={{ gap: S.md, width: '100%' }}>
            <If when={!props.compact}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <View style={{ flex: 1, gap: z(2) }}>
                        <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                            {`On ${words.computer}`}
                        </Text>
                        <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                            {localInfo()
                                ? machineLine(localInfo()!)
                                : 'Models that run here: free, private, and without a connection.'}
                        </Text>
                    </View>
                    <If when={!finding()}>
                        <Button label="Find a model…" onPress={() => openFinder()} />
                    </If>
                </View>
            </If>
            <If when={rows() > 0}>
                <View style={card()}>
                    <Each of={localInfo()?.downloads ?? []} key={(d: Download) => d.id}>
                        {(d, i) => <DownloadRow d={d} first={() => i() === 0} />}
                    </Each>
                    <Each of={localInfo()?.models ?? []} key={(m: Here) => m.id}>
                        {(m, i) => (
                            <HereRow
                                m={m}
                                first={() => i() === 0 && !localInfo()?.downloads.length}
                            />
                        )}
                    </Each>
                </View>
            </If>
            <If when={problem()}>
                <Text style={{ fontSize: T.meta, color: RED, userSelect: 'text' }}>
                    {problem()}
                </Text>
            </If>
            <If when={finding()}>
                <Find tall={() => !props.compact} />
            </If>
            <If when={!props.compact && rows() === 0 && !finding() && !!localInfo()}>
                <Muted>
                    None yet. A model here is free to use and what you say to it stays here. It's
                    slower than the big ones and knows less.
                </Muted>
            </If>
        </View>
    );
}
