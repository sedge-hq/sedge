// Models that run on this computer (Settings › Models, and the welcome): the ones here, the ones on their
// way, and finding more. The daemon does all of it (LocalModels, SearchLocalModels, DownloadLocalModel,
// PauseLocalModel, RemoveLocalModel), as it does for the terminal's /local-models; a download goes on
// when the app is closed. The models come from Hugging Face and llama.cpp runs them.
import { Clipboard, computed, Scroll, type ScrollRef, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import {
    abilities,
    bytes,
    canSuggestLocal,
    inProgress,
    recommendedLocal,
    roomForModel,
    choiceOf,
    downloadLine,
    FIT,
    combineModels,
    modelMatches,
    defaultFilters,
    type ModelFilters,
    modelSizes,
    modelFormats,
    modelSorts,
    modelTypes,
    modelFits,
    machineLine,
    speedWords,
} from '../../../../packages/protocol/src/local-words';
import { chosenModel } from '../model-order';
import { Working } from '../sprout';
import { Choice, Pages, pageOffset } from '../browse-controls';
import { openEndpoint } from './endpoints';
import { chooseModelIfNone } from './models';
import { Icon } from '../glyphs';
import { messageOf } from '../daemon';
import { chooseOption } from '../modelpicker';
import { openExternal } from '../run';
import { front } from '../sessions';
import { daemon, models, refreshSettings } from '../store';
import { chatsSignedIn } from '../tabs';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Button, Muted } from '../ui';
import { words } from '../prefs';

type Fit = 'good' | 'tight' | 'slow' | 'no';
type Hit = {
    format?: 'gguf' | 'mlx';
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
    repo: string;
    quant: string;
    id: string;
    name: string;
    state: 'downloading' | 'checking' | 'paused' | 'failed';
    received: number;
    total: number;
    problem?: string;
};
type Info = {
    machine: { name: string; memory: number; fast: number; graphics: boolean; mlx?: boolean };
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
let polling: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<void> | undefined;
let again = false;
export function loadLocalModels(): Promise<void> {
    clearTimeout(polling);
    if (refreshing) {
        again = true;
        return refreshing;
    }
    const refresh = async () => {
        try {
            do {
                again = false;
                const before = localInfo();
                const next = await daemon.call<Info>('LocalModels');
                // An action completed while this status was travelling. Fetch
                // again before showing a cancelled download or choosing a model.
                if (again) continue;
                localInfo.set(next);
                const added =
                    before && next.models.find((m) => !before.models.some((b) => b.id === m.id));
                if (added) await arrive(added);
            } while (again);
        } catch (e) {
            console.warn(`local models: ${messageOf(e)}`);
        } finally {
            refreshing = undefined;
            if (localInfo()?.downloads.some(inProgress))
                polling = setTimeout(() => void loadLocalModels(), 1000);
        }
    };
    return (refreshing = refresh());
}
daemon.onConnect(() => void loadLocalModels());

/** A model just came: chats can pick it, and a sedge that had none thinks with it. */
async function arrive(model: Here) {
    await refreshSettings();
    if (chosenModel(models())) await chatsSignedIn();
    else await useModel(model.id);
}

export async function useModel(id: string) {
    const chat = front();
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
        if (!chat.items().some((item) => item.kind === 'user')) await chat.setModel(PROVIDER, id);
    } catch (e) {
        problem.set(messageOf(e));
    }
}

const pending = signal<Record<string, string>>({});
const keyOf = (repo: string, quant: string) => repo + '@' + quant;
async function act(
    tag: string,
    payload: { repo: string; quant: string } | { id: string; resume?: boolean },
) {
    const key = 'repo' in payload ? keyOf(payload.repo, payload.quant) : payload.id;
    if (pending()[key]) return;
    const label =
        tag === 'DownloadLocalModel'
            ? 'Starting…'
            : tag === 'RemoveLocalModel'
              ? 'Cancelling…'
              : 'resume' in payload && payload.resume
                ? 'Resuming…'
                : 'Pausing…';
    pending.set({ ...pending(), [key]: label });
    problem.set('');
    try {
        await daemon.call(tag, payload);
        await loadLocalModels();
    } catch (e) {
        const error = messageOf(e);
        problem.set(
            /\b(?:EACCES|EIO|ENOSPC|EPERM|ENOENT|EBUSY)\b/.test(error)
                ? 'Couldn’t update the model files. Check free space and folder access, then try again.'
                : error,
        );
        await loadLocalModels();
    } finally {
        const rest = { ...pending() };
        delete rest[key];
        pending.set(rest);
    }
}

// Never hold up setup or disturb a search in Models while the catalogue is loading.
const suggestions = signal<Hit[] | null>(null);
let suggesting: Promise<Hit[]> | undefined;
function suggest() {
    return (suggesting ??= daemon
        .call<Hit[]>('SearchLocalModels', {})
        .then((found) => {
            suggestions.set(found);
            return found;
        })
        .finally(() => {
            suggesting = undefined;
        }));
}

export const localPick = computed(() => {
    const info = localInfo();
    return info ? recommendedLocal(info, suggestions() ?? []) : undefined;
});

export function checkLocalFit() {
    const info = localInfo();
    if (
        info &&
        canSuggestLocal(info) &&
        !suggestions() &&
        !info.downloads.length &&
        !info.models.length
    )
        void suggest().catch(() => {
            // Setup keeps working offline. Opening the finder explicitly retries and shows any error.
        });
}

export function LocalRecommendation() {
    const description = () => {
        const hit = localPick();
        const info = localInfo();
        if (!hit || !info) return '';
        const choice = choiceOf(hit);
        return `${machineLine(info)}\n${bytes(choice.size + info.extra)} download · ${bytes(info.free)} free · ${speedWords(choice.speed)}`;
    };
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                padding: S.md,
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
                backgroundColor: C().raised,
            }}
        >
            <Icon name="chip" size={19} color={C().fg2} />
            <View style={{ flex: 1, minWidth: 0, gap: S.xs }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {`Run ${localPick()?.name ?? 'a model'} on ${words.computer}`}
                </Text>
                <Text style={{ fontSize: T.meta, lineHeight: z(16), color: C().fg2 }}>
                    {description()}
                </Text>
            </View>
            <Button label="Review" onPress={() => openFinder()} />
        </View>
    );
}

const page = signal(0);
const format = signal<'GGUF' | 'MLX'>('GGUF');
const nextPage = signal<string | undefined>(undefined);
const browseProblem = signal('');
const filters = signal<ModelFilters>(defaultFilters);
const expanded = signal('');
const width = signal(720);
// Keep the initial recommendations together, even on a short screen where the list scrolls.
const pageSize = 6;
let list: ScrollRef | undefined;
const ordered = computed(() => {
    const best =
        asked() === '' && format() === 'GGUF'
            ? hits().find((h) => h.repo === localPick()?.repo)
            : undefined;
    return best ? [best, ...hits().filter((hit) => hit !== best)] : hits();
});
const matches = computed(() => modelMatches(ordered(), filters(), picked()));
const visible = computed(() => {
    const start = pageOffset(page(), matches().length, pageSize);
    return matches().slice(start, start + pageSize);
});
type Match = ReturnType<typeof matches>[number];
const go = (index = 0) => {
    page.set(index);
    expanded.set('');
    list?.scrollTo({ y: 0, animated: false });
};
const changed = () =>
    filters().size !== defaultFilters.size ||
    filters().type !== defaultFilters.type ||
    filters().fit !== defaultFilters.fit ||
    filters().sort !== defaultFilters.sort;
const filterBy = (changes: Partial<ModelFilters>) => {
    filters.set({ ...filters(), ...changes });
    go();
};
let turn = 0;
let typing: ReturnType<typeof setTimeout> | undefined;
async function look(text: string, more = false) {
    clearTimeout(typing);
    const mine = ++turn;
    const mlx = format() === 'MLX';
    looking.set(true);
    browseProblem.set('');
    if (!more) {
        nextPage.set(undefined);
        hits.set([]);
        go();
    }
    try {
        const before = matches().length;
        const browse = (cursor?: string) =>
            daemon.call<{ hits: Hit[]; next?: string }>('BrowseLocalModels', {
                query: text,
                format: mlx ? 'mlx' : 'gguf',
                ...(cursor ? { cursor } : {}),
            });
        // Start with the quick recommendation list. An empty cursor means
        // the first page of the live directory is available beyond that list.
        let found: { hits: Hit[]; next?: string };
        if (!more && !text && !mlx) {
            const picks = await suggest();
            if (mine !== turn) return;
            found = picks.length ? { hits: picks, next: '' } : await browse();
        } else found = await browse(more ? nextPage() : undefined);
        if (mine !== turn) return;
        asked.set(text);
        hits.set(combineModels(more ? hits() : [], found.hits));
        nextPage.set(found.next);
        if (more) {
            if (matches().length === before)
                browseProblem.set(
                    found.next
                        ? 'No new matches in this batch. Load more or adjust the filters.'
                        : 'You’ve reached the end.',
                );
            else go(filters().sort === 'Suggested' ? Math.floor(before / pageSize) : 0);
        }
    } catch (e) {
        if (mine === turn) browseProblem.set(messageOf(e));
    } finally {
        if (mine === turn) looking.set(false);
    }
}
function type(text: string) {
    query.set(text);
    turn++;
    looking.set(true);
    clearTimeout(typing);
    hits.set([]);
    nextPage.set(undefined);
    browseProblem.set('');
    typing = setTimeout(() => void look(text.trim()), 360);
}
function changeFormat(value: 'GGUF' | 'MLX') {
    if (format() === value) return;
    format.set(value);
    filterBy({ sort: 'Suggested' });
    void look(query().trim());
}
function close() {
    turn++;
    clearTimeout(typing);
    looking.set(false);
    finding.set(false);
}

export function openFinder(text = '') {
    finding.set(true);
    if (
        asked() === text &&
        query() === text &&
        hits().length &&
        !browseProblem() &&
        !looking() &&
        format() === 'GGUF'
    )
        return;
    filters.set(defaultFilters);
    query.set(text);
    format.set('GGUF');
    void look(text);
}

const FIT_COLOR: Record<Fit, () => string> = {
    good: () => C().accent,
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
                backgroundColor: props.fit() === 'good' ? C().tint : C().sunken,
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
    const inUse = () => chosenModel(models())?.id === `${PROVIDER}/${props.m().id}`;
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
                            <Text style={{ fontSize: T.meta, color: C().accent }}>
                                sedge's default model
                            </Text>
                        </If>
                        <Button label="Delete" onPress={() => deleting.set(props.m().id)} />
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

function Downloads() {
    return (
        <Each of={localInfo()?.downloads ?? []} key={(d: Download) => d.id}>
            {(d, i) => <DownloadRow d={d} first={() => i() === 0} />}
        </Each>
    );
}

function DownloadRow(props: { d: () => Download; first: () => boolean }) {
    const status = () => pending()[props.d().id];
    const going = () => props.d().state === 'downloading' || props.d().state === 'checking';
    const share = () => Math.min(1, props.d().received / Math.max(1, props.d().total));
    return (
        <View style={row(props.first())}>
            <View style={{ flex: 1, minWidth: 0, gap: z(6) }}>
                <Name text={() => props.d().name + ' · ' + props.d().quant} />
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
                    {status() || downloadLine(props.d())}
                </Text>
            </View>
            <If when={props.d().state !== 'checking'}>
                <Button
                    disabled={!!status()}
                    label={going() ? 'Pause' : props.d().state === 'failed' ? 'Try again' : 'Go on'}
                    onPress={() =>
                        void act('PauseLocalModel', { id: props.d().id, resume: !going() })
                    }
                />
            </If>
            <Button
                label={status() === 'Cancelling…' ? 'Cancelling…' : 'Cancel'}
                disabled={!!status()}
                tooltip="Deletes what was downloaded"
                onPress={() => void act('RemoveLocalModel', { id: props.d().id })}
            />
        </View>
    );
}

function HitRow(props: { m: () => Match; first: () => boolean }) {
    const hit = () => props.m().hit;
    const choice = () => props.m().choice;
    const quant = () => choice().quant;
    const mlx = () => hit().format === 'mlx';
    const open = () => expanded() === hit().repo;
    const toggle = () => expanded.set(open() ? '' : hit().repo);
    const small = () => width() < z(470);
    const copied = signal(false);
    const recommended = () =>
        !mlx() && asked() === '' && localPick()?.repo === hit().repo && quant() === hit().best;
    const space = () =>
        !localInfo() ||
        roomForModel(localInfo()!.free, choice().size + (mlx() ? 0 : localInfo()!.extra));
    const installed = () =>
        localInfo()?.models.find((m) => m.repo === hit().repo && m.quant === quant());
    const transfer = () =>
        localInfo()?.downloads.find((d) => d.repo === hit().repo && d.quant === quant());
    const current = () =>
        !!installed() && chosenModel(models())?.id === PROVIDER + '/' + installed()!.id;
    const known = () =>
        pending()[keyOf(hit().repo, quant())] ??
        (installed()
            ? current()
                ? 'In use'
                : 'Use'
            : transfer()
              ? inProgress(transfer()!)
                  ? 'Downloading…'
                  : transfer()!.state === 'failed'
                    ? 'Failed'
                    : 'Paused'
              : null);
    const variants = () =>
        chooseOption(
            'Choose a size for ' + hit().name,
            props.m().choices.map((c) => ({
                value: c.quant,
                label: bytes(c.size) + (c.quant === hit().best ? ' · suggested' : ''),
                detail: `${FIT[c.fit]} · ${speedWords(c.speed)} · ${c.quant}`,
            })),
            quant(),
            (q) => picked.set({ ...picked(), [hit().repo]: q }),
        );
    const summary = () => [bytes(choice().size), 'from ' + hit().by].join('  ·  ');
    const info = () =>
        [
            quant(),
            hit().params > 0 ? Math.round(hit().params * 10) / 10 + 'B parameters' : '',
            hit().context > 0 ? Math.round(hit().context / 1024) + 'K context' : '',
            !mlx() && choice().speed ? speedWords(choice().speed) : '',
            hit().tools ? 'tools' : '',
            hit().thinking ? 'reasoning' : '',
            hit().vision ? 'pictures' : '',
            !mlx() && !hit().tools ? 'chat only' : '',
        ]
            .filter(Boolean)
            .join(' · ');
    const blocked = () => choice().fit === 'no' || !space();
    return (
        <View
            style={{
                paddingHorizontal: S.md,
                paddingVertical: S.md,
                gap: S.md,
                borderTopWidth: props.first() ? 0 : 1,
                borderColor: C().border,
            }}
        >
            <View
                style={{
                    flexDirection: small() ? 'column' : 'row',
                    alignItems: small() ? 'stretch' : 'center',
                    gap: S.md,
                }}
            >
                <View style={{ flex: small() ? undefined : 1, minWidth: 0, gap: S.xs }}>
                    <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
                        <Name text={() => hit().name} />
                        <If when={recommended()} else={<FitPill fit={() => choice().fit} />}>
                            <Text
                                style={{ fontSize: T.meta, color: C().accent, fontWeight: '600' }}
                            >
                                Best fit
                            </Text>
                        </If>
                    </View>
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: C().fg2,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {installed() || space()
                            ? summary()
                            : `Needs ${bytes(choice().size + (mlx() ? 0 : (localInfo()?.extra ?? 0)))} plus 2 GB of spare space`}
                    </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: S.sm }}>
                    <Button
                        label={open() ? 'Less' : mlx() ? 'How to use' : 'Details'}
                        onPress={toggle}
                    />
                    <If
                        when={!mlx()}
                        else={
                            <Button
                                label="Connect"
                                tooltip="Connect to a local LM Studio server"
                                onPress={() => openEndpoint('LM Studio', chooseModelIfNone)}
                            />
                        }
                    >
                        <Button
                            label={known() ?? 'Download'}
                            tone={recommended() && !known() ? 'primary' : 'plain'}
                            disabled={installed() ? current() : !!known() || blocked()}
                            tooltip={
                                installed()
                                    ? current()
                                        ? 'Default model'
                                        : 'Use this installed model as the default'
                                    : choice().fit === 'no'
                                      ? 'Needs more memory. Look for a smaller size under Details.'
                                      : !space()
                                        ? 'Needs more free space'
                                        : undefined
                            }
                            onPress={() =>
                                installed()
                                    ? void useModel(installed()!.id)
                                    : void act('DownloadLocalModel', {
                                          repo: hit().repo,
                                          quant: quant(),
                                      })
                            }
                        />
                    </If>
                </View>
            </View>
            <If when={open()}>
                <View
                    style={{
                        backgroundColor: C().sunken,
                        borderRadius: R.sm,
                        padding: S.md,
                        gap: S.sm,
                    }}
                >
                    <Text style={{ color: C().fg, fontSize: T.ui, userSelect: 'text' }}>
                        {hit().repo}
                    </Text>
                    <If when={info()}>
                        <Muted>{info()}</Muted>
                    </If>
                    <If when={mlx()}>
                        <Muted>
                            In LM Studio, paste this model’s address into Discover, download it and
                            load it. Start the server under Developer, then choose Connect here.
                            Memory fit is an estimate.
                        </Muted>
                    </If>
                    <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
                        <If when={!mlx() && props.m().choices.length > 1}>
                            <Button
                                label={`Choose size · ${props.m().choices.length}`}
                                menu
                                onPress={variants}
                            />
                        </If>
                        <If when={mlx()}>
                            <Button
                                label={copied() ? 'Copied' : 'Copy address'}
                                onPress={() =>
                                    void Clipboard.writeText(
                                        'https://huggingface.co/' + hit().repo,
                                    ).then(() => copied.set(true))
                                }
                            />
                        </If>
                        <Button
                            label="Hugging Face"
                            icon="globe"
                            onPress={() =>
                                void openExternal('https://huggingface.co/' + hit().repo)
                            }
                        />
                    </View>
                </View>
            </If>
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
    const narrow = () => width() < z(500);
    const mlx = () => format() === 'MLX';
    const height = () =>
        Math.min(visible().length, narrow() ? 2 : props.tall() ? 5 : 3) *
        (narrow() ? z(105) : z(64));
    return (
        <View
            style={{ ...card(), ...(props.tall() ? { flex: 1, minHeight: 0 } : {}) }}
            onLayout={(e) => width.set(e.bounds.size.width)}
        >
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
                    accessibilityLabel="Search models"
                    placeholder="Search by model or publisher"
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
                <If when={!!query()}>
                    <Button
                        label="Clear"
                        onPress={() => {
                            query.set('');
                            void look('');
                        }}
                    />
                </If>
                <Button label="Close" onPress={close} />
            </View>
            <View
                style={{ padding: S.md, gap: S.sm, borderBottomWidth: 1, borderColor: C().border }}
            >
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: S.sm,
                    }}
                >
                    <If when={!!localInfo()?.machine.mlx}>
                        <Choice
                            title="Format · GGUF runs in sedge, MLX uses an external app"
                            options={modelFormats}
                            value={format()}
                            describe={(option) =>
                                option === 'GGUF'
                                    ? 'GGUF · Run in sedge'
                                    : 'MLX · Connect a separate app'
                            }
                            choose={changeFormat}
                        />
                    </If>
                    <Choice
                        title="Download size"
                        options={modelSizes}
                        value={filters().size}
                        choose={(value) => filterBy({ size: value })}
                    />
                    <Choice
                        title="Model type or capability"
                        options={modelTypes}
                        value={filters().type}
                        choose={(value) => filterBy({ type: value })}
                    />
                    <Choice
                        title="Fit on this computer"
                        options={modelFits}
                        value={filters().fit}
                        choose={(value) => filterBy({ fit: value })}
                    />
                    <Choice
                        title="Sort the loaded results"
                        options={
                            mlx() ? modelSorts.filter((s) => s !== 'Fastest first') : modelSorts
                        }
                        value={filters().sort}
                        choose={(value) => filterBy({ sort: value })}
                    />
                    <If when={changed()}>
                        <Button label="Reset" onPress={() => filterBy(defaultFilters)} />
                    </If>
                </View>
                <If
                    when={looking()}
                    else={
                        <Text style={{ color: C().fg2, fontSize: T.meta }}>
                            {mlx()
                                ? 'MLX uses a separate app such as LM Studio. Choose How to use for setup.'
                                : [
                                      asked() === '' && nextPage() === '' && !changed()
                                          ? 'Suggested for ' + words.computer
                                          : 'GGUF · runs in sedge',
                                      localInfo() ? bytes(localInfo()!.free) + ' free' : '',
                                      localInfo()?.extra
                                          ? 'First download includes ' +
                                            bytes(localInfo()!.extra) +
                                            ' for llama.cpp'
                                          : '',
                                  ]
                                      .filter(Boolean)
                                      .join('   ·   ')}
                        </Text>
                    }
                >
                    <Working label="Finding models…" />
                </If>
            </View>
            <If when={matches().length || nextPage() !== undefined}>
                <View
                    style={{
                        padding: S.sm,
                        paddingLeft: S.md,
                        borderBottomWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Pages
                        size={pageSize}
                        index={page()}
                        total={matches().length}
                        unit="model"
                        busy={looking()}
                        more={nextPage() !== undefined}
                        compact={narrow()}
                        go={go}
                        load={() => void look(query().trim(), true)}
                    />
                </View>
            </If>
            <If when={browseProblem()}>
                <View
                    style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: S.md }}
                >
                    <Text style={{ flex: 1, fontSize: T.ui, color: C().fg2 }}>
                        {browseProblem()}
                    </Text>
                    <If when={!hits().length}>
                        <Button label="Try again" onPress={() => void look(query().trim())} />
                    </If>
                </View>
            </If>
            <If when={!looking() && !matches().length && !browseProblem()}>
                <View style={{ padding: S.lg, gap: S.sm }}>
                    <Text style={{ fontSize: T.ui, color: C().fg, fontWeight: '600' }}>
                        No matches in these results
                    </Text>
                    <Muted>
                        {nextPage() !== undefined
                            ? 'Search further or adjust the filters.'
                            : 'Try fewer words or a different filter.'}
                    </Muted>
                </View>
            </If>
            <If when={visible().length > 0}>
                <Scroll
                    ref={(r) => {
                        list = r;
                    }}
                    style={
                        props.tall()
                            ? { flex: 1, minHeight: 0 }
                            : { height: expanded() ? Math.max(height(), z(225)) : height() }
                    }
                >
                    <Each of={visible()} key={(m: Match) => m.hit.repo}>
                        {(m, i) => <HitRow m={m} first={() => i() === 0} />}
                    </Each>
                </Scroll>
            </If>
        </View>
    );
}

/** The section on the Models page; in the welcome, `compact`, without its own title. */
export function LocalModels(props: { compact?: boolean }) {
    void loadLocalModels();
    const full = () => finding() && !props.compact;
    const rows = () =>
        (localInfo()?.downloads.length ?? 0) + (full() ? 0 : (localInfo()?.models.length ?? 0));
    return (
        <View style={{ gap: S.md, width: '100%', ...(full() ? { flex: 1, minHeight: 0 } : {}) }}>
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
                        <Button label="Find a model" onPress={() => openFinder()} />
                    </If>
                </View>
            </If>
            <If when={rows() > 0}>
                <View style={card()}>
                    <If when={full() && rows() > 1} else={<Downloads />}>
                        <Scroll style={{ height: z(98) }}>
                            <Downloads />
                        </Scroll>
                    </If>
                    <Each of={full() ? [] : (localInfo()?.models ?? [])} key={(m: Here) => m.id}>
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
                    Download a model to chat offline. Compare the download size and estimated speed
                    before you choose.
                </Muted>
            </If>
        </View>
    );
}
