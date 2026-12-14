// Chat extensions share pi's package list with the terminal. Browse works independently of
// loading installed packages. Registry results only become code after an explicit installation.
import { computed, signal, Text, View, Scroll, type ScrollRef } from 'nsh';
import { Button as Press, Input } from 'nsh/base';
import { Paths } from 'sedge-native';
import {
    extensionPage,
    extensionTopics,
    npmSourceName,
    type ExtensionTopic,
    type ExtensionPage,
    weeklyDownloads,
    type ExtensionHit as Hit,
} from '../../../../packages/core/src/extensions';
import { Icon, type IconName } from '../glyphs';
import { Working } from '../sprout';
import { front } from '../sessions';
import { config } from '../config';
import { run } from '../run';
import { listedPackages, packageName, pastedSource, settingsPackages } from '../pi-packages';
import { C, R, S, SEDGE, SEDGE_DIM, T, z, DANGER } from '../theme';
import { Button, focusRing, Muted } from '../ui';
import { AGENT_DIR, sedge } from './connectors';

import { Choice, Pages, pageOffset } from '../browse-controls';
import {
    combineExtensions,
    filters,
    sorts,
    visibleExtensions,
    type Sort,
    type Filter,
} from '../extension-directory';
import {
    ExtensionSetup,
    SetupOffer,
    packageDetails,
    type InstalledExtension as Installed,
} from './extension-setup';

const setup = signal<Installed | null>(null);
const offered = signal<Installed | null>(null);
// Consent is for one request and one chat. Remounting the directory after a
// tab switch must never send another request.
let pendingSetup: { chat: ReturnType<typeof front>; model?: string } | undefined;
function openSetup(entry: Installed | null, choice?: 'local' | 'guided') {
    offered.set(null);
    pendingSetup = choice
        ? { chat: front(), model: choice === 'guided' ? front().model() : undefined }
        : undefined;
    setup.set(entry);
}
function takeRequest() {
    const pending = pendingSetup;
    pendingSetup = undefined;
    return pending?.chat === front() ? pending : undefined;
}
export function chooseSetup(choice: 'skip' | 'local' | 'guided') {
    const entry = offered();
    if (!entry) return;
    if (choice === 'skip') {
        offered.set(null);
        return;
    }
    openSetup(entry, choice);
}
const page = signal(0);
const pageSize = 10;
const next = signal<number | undefined>(undefined);
const topic = signal<ExtensionTopic | 'All topics'>('All topics');
const sort = signal<Sort>('Suggested');
const filter = signal<Filter>('All extensions');
const width = signal(800);
let results: ScrollRef | undefined;
const go = (index = 0) => {
    page.set(index);
    results?.scrollTo({ y: 0, animated: false });
};

const installed = signal<Installed[] | null>(null);
const hits = signal<Hit[]>([]);
const query = signal('');
const mode = signal<'Discover' | 'Installed'>('Discover');
const searching = signal(false);
const searchError = signal('');
const confirming = signal<string | null>(null);
const removing = signal<string | null>(null);
const installing = signal<string | null>(null);
const note = signal<{ message: string; error?: boolean } | null>(null);
const busy = () => !!installing() || !!removing();
const installedFor = (name: string) =>
    (installed() ?? []).find(
        (e) =>
            e.source === name ||
            (e.source.startsWith('npm:') && e.name === (npmSourceName(name) ?? name)),
    );
const isInstalled = (name: string) => !!installedFor(name);
const visible = computed(() => visibleExtensions(hits(), sort(), filter(), isInstalled));
const shown = computed(() => {
    const start = pageOffset(page(), visible().length, pageSize);
    return visible().slice(start, start + pageSize);
});

const matching = computed(() => {
    const q = query().trim().toLowerCase();
    return (installed() ?? []).filter(
        (e) => !q || `${e.name} ${e.description}`.toLowerCase().includes(q),
    );
});

function metadata(path: string): { description?: string; version?: string } {
    try {
        const raw = Paths.readBytes(path, 100_000);
        if (raw) return JSON.parse(new TextDecoder().decode(raw)) ?? {};
    } catch {
        // A partial package shouldn't hide the other installed extensions.
    }
    return {};
}

let loading = 0;
export async function loadExtensions() {
    const revision = ++loading;
    const list: Installed[] = [];
    const settings = Paths.readBytes(config.join(AGENT_DIR, 'settings.json'), 1_000_000);
    // A new profile has no settings yet. Don't launch pi just to read an empty list.
    let sources = settings ? settingsPackages(new TextDecoder().decode(settings)) : [];
    if (sources === null || (!settings && Paths.list(AGENT_DIR).includes('settings.json'))) {
        const fallback = await sedge(['pi', 'list'], 30_000).catch(() => null);
        if (loading !== revision) return;
        sources = listedPackages(fallback?.stdout ?? '');
        if (fallback?.code !== 0)
            note.set({
                error: true,
                message: 'Couldn’t read your installed packages. Check the agent settings file.',
            });
    }
    for (const source of sources) {
        const name = packageName(source);
        const data =
            source.startsWith('npm:') && npmSourceName(source)
                ? metadata(config.join(AGENT_DIR, 'npm', 'node_modules', name, 'package.json'))
                : {};
        list.push({
            name,
            description: data.description ?? '',
            version: data.version ?? null,
            kind: 'package',
            source,
        });
    }
    const folder = config.join(AGENT_DIR, 'extensions');
    for (const file of Paths.list(folder).filter((f) => /\.(ts|js|mjs)$/.test(f))) {
        const source = config.join(folder, file);
        const head = new TextDecoder().decode(Paths.readBytes(source, 600) ?? new Uint8Array());
        const first = /\/\*\*?\s*\n?\s*\*?\s*([^\n]+)/.exec(head);
        list.push({
            name: file.replace(/\.(ts|js|mjs)$/, ''),
            description: first?.[1]?.replace(/\*\/$/, '').trim() ?? '',
            version: null,
            kind: 'file',
            source,
        });
    }
    installed.set(list);
}

const failed = (result: { stderr: string; stdout: string }) =>
    (result.stderr || result.stdout).trim().split('\n').filter(Boolean).slice(-2).join(' ') ||
    'Please try again.';
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function install(name: string) {
    if (busy()) return;
    confirming.set(null);
    offered.set(null);
    installing.set(name);
    note.set(null);
    try {
        const result = await sedge(['pi', 'install', pastedSource(name) ?? `npm:${name}`], 300_000);
        if (result.code !== 0) throw new Error(failed(result));
        await loadExtensions();
        const added = installedFor(name);
        if (added) offered.set(added);
        else note.set({ message: 'Installed ' + name + '. Open Installed to see setup options.' });
    } catch (e) {
        note.set({ error: true, message: `Couldn't install ${name}. ${reason(e)}` });
    } finally {
        installing.set(null);
    }
}

async function remove(e: Installed) {
    if (busy()) return;
    offered.set(null);
    removing.set(e.name);
    confirming.set(null);
    note.set(null);
    try {
        const result =
            e.kind === 'package'
                ? await sedge(['pi', 'remove', e.source], 60_000)
                : config.os === 'windows'
                  ? await run(
                        'powershell.exe',
                        [
                            '-NoProfile',
                            '-NonInteractive',
                            '-Command',
                            'Remove-Item -LiteralPath $env:SEDGE_EXTENSION_FILE -ErrorAction Stop',
                        ],
                        {
                            cwd: config.appData,
                            env: { ...config.env, SEDGE_EXTENSION_FILE: e.source },
                        },
                    )
                  : await run('rm', [e.source], { cwd: config.appData, env: config.env });
        if (result.code !== 0) throw new Error(failed(result));
        await loadExtensions();
        note.set({ message: `Removed ${e.name}. Reload open chats to stop using it.` });
    } catch (error) {
        note.set({ error: true, message: `Couldn't remove ${e.name}. ${reason(error)}` });
    } finally {
        removing.set(null);
    }
}

let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let popular: { at: number; page: ExtensionPage } | undefined;
let activeSearch: AbortController | undefined;
async function search(mine: number, more = false) {
    if (mine !== generation) return;
    const text = query().trim();
    const category = topic();
    const browse = !text && category === 'All topics' && !more;
    const controller = new AbortController();
    activeSearch = controller;
    try {
        const result =
            browse && popular && Date.now() - popular.at < 300_000
                ? popular.page
                : await extensionPage(text, {
                      from: more ? next() : undefined,
                      topic: category === 'All topics' ? undefined : category,
                      signal: controller.signal,
                  });
        if (mine !== generation) return;
        if (browse && popular?.page !== result) popular = { at: Date.now(), page: result };
        const before = visible().length;
        hits.set(more ? combineExtensions(hits(), result.hits) : result.hits);
        next.set(result.next);
        if (more) {
            const added = visible().length - before;
            // The default order is append-only. When sorting, the new matches
            // can go anywhere, so show the highest ranking ones first.
            if (added > 0) go(sort() === 'Suggested' ? Math.floor(before / pageSize) : 0);
            else
                note.set({
                    message:
                        result.next === undefined
                            ? 'No more matches.'
                            : 'No new matches in this batch. Try another page or adjust your filters.',
                });
        }
    } catch {
        if (mine === generation)
            searchError.set(
                'Couldn’t reach the extension directory. Check your connection and try again.',
            );
    } finally {
        if (mine === generation) {
            activeSearch = undefined;
            searching.set(false);
        }
    }
}
function more() {
    if (searching() || next() === undefined) return;
    note.set(null);
    searchError.set('');
    searching.set(true);
    void search(++generation, true);
}
function update(text: string, delay = 0) {
    clearTimeout(timer);
    activeSearch?.abort();
    const mine = ++generation;
    setup.set(null);
    confirming.set(null);
    query.set(text);
    note.set(null);
    next.set(undefined);
    hits.set([]);
    searchError.set('');
    go();
    const discover = mode() === 'Discover';
    searching.set(discover);
    if (!discover) return;
    if (delay && text.trim()) timer = setTimeout(() => void search(mine), delay);
    else void search(mine);
}
function reset() {
    topic.set('All topics');
    filter.set('All extensions');
    sort.set('Suggested');
}
function switchTo(tab: 'Discover' | 'Installed') {
    if (mode() === tab) return;
    mode.set(tab);
    reset();
    update('');
}
export function searchFor(text: string) {
    reset();
    if (/^setup(?:\s|$)/i.test(text)) {
        const name = text.slice(5).trim();
        mode.set('Installed');
        update(name);
        const mine = generation;
        void loadExtensions().then(() => {
            if (mine === generation && name) openSetup(installedFor(name) ?? null);
        });
        return;
    }
    mode.set('Discover');
    update(text);
}

function iconFor(name: string): IconName {
    if (/web|browser|search/.test(name)) return 'globe';
    if (/agent|team/.test(name)) return 'agent';
    if (/memory|context/.test(name)) return 'memory';
    if (/review|code|git/.test(name)) return 'diff';
    return 'plug';
}

const card = () =>
    ({
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.md,
        backgroundColor: C().raised,
    }) as const;

function Entry(props: {
    first: boolean;
    title: string;
    meta: string;
    line: string;
    icon: IconName;
    action: any;
    below?: any;
}) {
    return (
        <View
            style={{
                borderTopWidth: props.first ? 0 : 1,
                borderColor: C().border,
                paddingVertical: S.md,
                paddingHorizontal: width() < z(540) ? S.sm : S.lg,
                gap: S.md,
            }}
        >
            <View
                style={{
                    flexDirection: width() < z(455) ? 'column' : 'row',
                    alignItems: width() < z(455) ? 'stretch' : 'center',
                    gap: S.md,
                }}
            >
                <If when={width() >= z(600)}>
                    <View
                        style={{
                            width: z(36),
                            height: z(36),
                            borderRadius: R.md,
                            backgroundColor: C().sunken,
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <Icon name={props.icon} size={18} color={C().fg2} />
                    </View>
                </If>
                <View style={{ minWidth: 0, flex: width() < z(455) ? undefined : 1, gap: S.xs }}>
                    <Text
                        style={{
                            fontSize: T.body,
                            fontWeight: '600',
                            color: C().fg,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {props.title}
                    </Text>
                    <Text
                        style={{
                            fontSize: T.ui,
                            color: C().fg2,
                            lineHeight: z(18),
                            numberOfLines: 2,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {props.line}
                    </Text>
                    <If when={props.meta}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                color: C().fg2,
                                numberOfLines: 1,
                                textOverflow: 'ellipsis',
                            }}
                        >
                            {props.meta}
                        </Text>
                    </If>
                </View>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        flexWrap: 'wrap',
                    }}
                >
                    {props.action}
                </View>
            </View>
            {props.below}
        </View>
    );
}

function ConfirmRemove(props: { name: string; message: string; accept: () => void }) {
    return (
        <If when={confirming() === props.name}>
            <View
                style={{
                    gap: S.md,
                    padding: S.md,
                    borderRadius: R.sm,
                    backgroundColor: C().sunken,
                }}
            >
                <Text
                    style={{ fontSize: T.ui, lineHeight: z(19), color: C().fg, userSelect: 'text' }}
                >
                    {props.message}
                </Text>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        flexWrap: 'wrap',
                    }}
                >
                    <View style={{ flex: 1 }} />
                    <Button label="Cancel" onPress={() => confirming.set(null)} />
                    <Button
                        label="Confirm removal"
                        tone="danger"
                        disabled={busy()}
                        onPress={props.accept}
                    />
                </View>
            </View>
        </If>
    );
}

function HitRow(props: { h: () => Hit; first: () => boolean }) {
    const hit = props.h;
    const known = () => isInstalled(hit().name);
    const details = () => !!npmSourceName(hit().name);
    return (
        <Entry
            first={props.first()}
            title={hit().name}
            icon={iconFor(hit().name)}
            line={hit().description || 'The publisher hasn’t added a description.'}
            meta={[
                hit().publisher ? `by ${hit().publisher}` : '',
                hit().version ? `v${hit().version}` : '',
                hit().weekly !== undefined ? weeklyDownloads(hit().weekly!) : '',
            ]
                .filter(Boolean)
                .join(' · ')}
            action={
                <>
                    <If when={details()}>
                        <Button
                            label="Details"
                            tooltip="Read the package page on npm"
                            onPress={() => packageDetails(hit().name)}
                        />
                    </If>
                    <Button
                        label={
                            known()
                                ? 'Set up'
                                : installing() === hit().name
                                  ? 'Installing…'
                                  : 'Install'
                        }
                        icon={known() ? 'check' : undefined}
                        disabled={busy()}
                        onPress={() => {
                            const found = installedFor(hit().name);
                            if (found) openSetup(found);
                            else void install(hit().name);
                        }}
                    />
                </>
            }
        />
    );
}

function InstalledRow(props: { e: () => Installed; first: () => boolean }) {
    const e = props.e;
    const file = () => e().kind === 'file';
    return (
        <Entry
            first={props.first()}
            title={e().name}
            icon={file() ? 'file' : iconFor(e().name)}
            line={e().description || e().source}
            meta={
                file()
                    ? 'Local extension'
                    : e().version
                      ? `Installed · v${e().version}`
                      : 'Installed'
            }
            action={
                <>
                    <Button label="Set up" onPress={() => openSetup(e())} />
                    <Button
                        label={removing() === e().name ? 'Removing…' : 'Remove'}
                        disabled={busy()}
                        onPress={() => confirming.set(e().source)}
                    />
                </>
            }
            below={
                <ConfirmRemove
                    name={e().source}
                    message={
                        file()
                            ? `Delete the extension file ${e().source}?`
                            : `Remove ${e().name} from your chats?`
                    }
                    accept={() => void remove(e())}
                />
            }
        />
    );
}

function Topic(props: { label: string; active: boolean; choose: () => void; icon?: IconName }) {
    return (
        <Press
            onPress={props.choose}
            accessibilityLabel={props.label}
            accessibilityState={{ selected: props.active }}
            focusVisibleStyle={focusRing()}
            hoverStyle={{ backgroundColor: C().hover }}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs + 2,
                height: z(30),
                paddingHorizontal: S.md,
                borderRadius: R.sm,
                backgroundColor: props.active ? C().selected : 'transparent',
            }}
        >
            <If when={props.icon}>
                <Icon name={props.icon!} size={14} color={props.active ? C().fg : C().fg2} />
            </If>
            <Text
                style={{
                    fontSize: T.ui,
                    fontWeight: props.active ? '600' : '400',
                    color: props.active ? C().fg : C().fg2,
                }}
            >
                {props.label}
            </Text>
        </Press>
    );
}

export function Extensions() {
    void loadExtensions();
    if (
        !searching() &&
        !hits().length &&
        !searchError() &&
        next() === undefined &&
        !setup() &&
        mode() === 'Discover'
    )
        update(query());
    return (
        <View
            style={{
                flex: 1,
                minHeight: 0,
                paddingHorizontal: width() < z(600) ? S.md : S.xl,
                paddingTop: S.lg,
                paddingBottom: S.md,
            }}
            onLayout={(e) => width.set(e.bounds.size.width)}
        >
            <If when={!!setup()} else={<Directory />}>
                <ExtensionSetup
                    entry={setup()!}
                    takeRequest={takeRequest}
                    close={() => openSetup(null)}
                />
            </If>
        </View>
    );
}

function Directory() {
    const browseMode = () => mode() === 'Discover';
    const direct = () => !!pastedSource(query());
    const changed = () =>
        topic() !== 'All topics' || filter() !== 'All extensions' || sort() !== 'Suggested';
    const installedPage = computed(() => {
        const offset = pageOffset(page(), matching().length, pageSize);
        return matching().slice(offset, offset + pageSize);
    });
    return (
        <View style={{ gap: S.md, flex: 1, minHeight: 0 }}>
            <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, flexWrap: 'wrap' }}
            >
                <View style={{ flex: 1, minWidth: z(225), gap: S.xs }}>
                    <Text style={{ fontSize: z(19), fontWeight: '600', color: C().fg }}>
                        Chat extensions
                    </Text>
                    <View style={{ minHeight: z(28), justifyContent: 'center' }}>
                        <If
                            when={busy() || searching()}
                            else={
                                <Text style={{ color: C().fg2, fontSize: T.ui }}>
                                    {browseMode()
                                        ? 'Extensions run code with your access. Install only ones you trust.'
                                        : 'Check what each extension adds to your chats.'}
                                </Text>
                            }
                        >
                            <Working
                                label={
                                    installing()
                                        ? `Installing ${installing()}…`
                                        : removing()
                                          ? `Removing ${removing()}…`
                                          : 'Finding extensions…'
                                }
                            />
                        </If>
                    </View>
                </View>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: z(2),
                        padding: z(3),
                        borderRadius: R.md,
                        backgroundColor: C().sunken,
                    }}
                >
                    <Topic
                        label="Discover"
                        active={browseMode()}
                        choose={() => switchTo('Discover')}
                    />
                    <Topic
                        label={`Installed · ${installed()?.length ?? 0}`}
                        active={!browseMode()}
                        choose={() => switchTo('Installed')}
                    />
                </View>
            </View>
            <View style={{ gap: S.sm }}>
                <View
                    style={{
                        ...card(),
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        height: z(40),
                        paddingHorizontal: S.md,
                    }}
                >
                    <Icon name="search" size={15} color={C().fg2} />
                    <Input
                        value={query()}
                        accessibilityLabel={
                            browseMode() ? 'Search extensions' : 'Filter installed extensions'
                        }
                        onChange={({ value }) => update(value, 300)}
                        onSubmit={() => update(query())}
                        submitBehavior="submit"
                        placeholder={
                            browseMode()
                                ? 'Search by task, name or package address'
                                : 'Filter installed extensions'
                        }
                        style={{
                            flex: 1,
                            fontSize: T.body,
                            color: C().fg,
                            borderWidth: 0,
                            padding: 0,
                            backgroundColor: 'transparent',
                            placeholderColor: C().fg2,
                        }}
                    />
                    <If when={!!query()}>
                        <Button label="Clear" onPress={() => update('')} />
                    </If>
                </View>
                <If when={browseMode() && !direct()}>
                    <View
                        style={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            gap: S.sm,
                            alignItems: 'center',
                        }}
                    >
                        <Choice
                            title="Filter by task"
                            options={['All topics', ...extensionTopics] as const}
                            value={topic()}
                            choose={(item) => {
                                topic.set(item);
                                update(query());
                            }}
                        />
                        <Choice
                            title="Filter loaded extensions"
                            options={filters}
                            value={filter()}
                            choose={(item) => {
                                filter.set(item);
                                go();
                            }}
                        />
                        <Choice
                            title="Sort loaded extensions"
                            options={sorts}
                            value={sort()}
                            choose={(item) => {
                                sort.set(item);
                                go();
                            }}
                        />
                        <If when={changed()}>
                            <Button
                                label="Reset"
                                onPress={() => {
                                    reset();
                                    update(query());
                                }}
                            />
                        </If>
                    </View>
                </If>
            </View>
            <If when={!!offered()}>
                <SetupOffer entry={offered()!} choose={chooseSetup} />
            </If>
            <Scroll
                ref={(ref) => {
                    results = ref;
                }}
                style={{ flex: 1, minHeight: 0 }}
            >
                <View style={{ gap: S.md, paddingBottom: S.md }}>
                    <If when={!!note()}>
                        <View
                            style={{
                                gap: S.sm,
                                flexDirection: 'row',
                                alignItems: 'center',
                                padding: S.md,
                                borderRadius: R.md,
                                backgroundColor: note()?.error ? C().raised : SEDGE_DIM,
                            }}
                        >
                            <Icon
                                name={note()?.error ? 'info' : 'check'}
                                size={15}
                                color={note()?.error ? DANGER : SEDGE}
                            />
                            <Text
                                style={{
                                    flex: 1,
                                    fontSize: T.ui,
                                    color: C().fg,
                                    userSelect: 'text',
                                }}
                            >
                                {note()?.message ?? ''}
                            </Text>
                            <Button label="Dismiss" onPress={() => note.set(null)} />
                        </View>
                    </If>
                    <If
                        when={browseMode()}
                        else={
                            <If
                                when={matching().length > 0}
                                else={
                                    <View
                                        style={{
                                            ...card(),
                                            padding: S.xl,
                                            gap: S.md,
                                            alignItems: 'flex-start',
                                        }}
                                    >
                                        <Muted>
                                            {query().trim()
                                                ? 'No installed extensions match.'
                                                : 'Your installed extensions will appear here.'}
                                        </Muted>
                                        <Button
                                            label="Discover extensions"
                                            onPress={() => switchTo('Discover')}
                                        />
                                    </View>
                                }
                            >
                                <View style={card()}>
                                    <Each of={installedPage()} key={(e: Installed) => e.source}>
                                        {(e, i) => <InstalledRow e={e} first={() => i() === 0} />}
                                    </Each>
                                </View>
                            </If>
                        }
                    >
                        <If when={!!searchError()}>
                            <View style={{ gap: S.md, alignItems: 'flex-start' }}>
                                <Muted>{searchError()}</Muted>
                                <Button
                                    label="Try again"
                                    icon="retry"
                                    onPress={() =>
                                        next() === undefined ? update(query()) : more()
                                    }
                                />
                            </View>
                        </If>
                        <If when={visible().length > 0}>
                            <View style={card()}>
                                <Each of={shown()} key={(h: Hit) => h.name}>
                                    {(h, i) => <HitRow h={h} first={() => i() === 0} />}
                                </Each>
                            </View>
                        </If>
                        <If when={!searching() && !searchError() && !visible().length}>
                            <View style={{ gap: S.sm, alignItems: 'flex-start', padding: S.md }}>
                                <Text
                                    style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}
                                >
                                    No matches in these results
                                </Text>
                                <Muted>
                                    {next() !== undefined
                                        ? 'Search further, try fewer words or change your filters.'
                                        : 'Try a different search or paste the full package address.'}
                                </Muted>
                                <If when={changed()}>
                                    <Button
                                        label="Clear filters"
                                        onPress={() => {
                                            reset();
                                            update(query());
                                        }}
                                    />
                                </If>
                            </View>
                        </If>
                    </If>
                </View>
            </Scroll>
            <If
                when={
                    browseMode()
                        ? !direct() && (visible().length > 0 || next() !== undefined)
                        : matching().length > pageSize
                }
            >
                <View style={{ paddingTop: S.sm, borderTopWidth: 1, borderColor: C().border }}>
                    <Pages
                        total={browseMode() ? visible().length : matching().length}
                        size={pageSize}
                        index={page()}
                        more={browseMode() && next() !== undefined}
                        busy={searching()}
                        compact={width() < z(540)}
                        go={go}
                        load={more}
                        unit="extension"
                    />
                </View>
            </If>
        </View>
    );
}

/** Developer builds can drive the same actions as the directory. */
export function devInstall(cmd: {
    setup?: string;
    install?: string;
    page?: number;
    more?: boolean;
    topic?: ExtensionTopic;
    filter?: Filter;
    sort?: Sort;
}) {
    if (cmd.page !== undefined) go(cmd.page);
    if (cmd.more) more();
    if (cmd.topic) {
        topic.set(cmd.topic);
        update(query());
    }
    if (cmd.filter) {
        filter.set(cmd.filter);
        go();
    }
    if (cmd.sort) {
        sort.set(cmd.sort);
        go();
    }
    if (cmd.setup) openSetup(installedFor(cmd.setup) ?? null);
    if (cmd.install) void install(cmd.install);
}
