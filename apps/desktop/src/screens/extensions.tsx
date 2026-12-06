// Connectors › Extensions: what extends sedge's chats (pi extensions and pi packages), as
// installed in the agent folder (`pi list` for packages, the extensions folder for loose files),
// and the pi package registry to find more: npm packages with the `pi-package` keyword (pi has no
// search of its own; pi.dev/packages lists the same). Installing asks first, naming the package
// and its publisher, since a package runs its code in your chats (`sedge pi install npm:<name>`).
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from '../glyphs';
import { Paths } from 'sedge-native';
import { sh } from '../projects';
import { listedPackages, packageName, pastedSource, settingsPackages } from '../pi-packages';
import { C, R, S, SEDGE, SEDGE_DIM, T, z, DANGER } from '../theme';
import { Button, Muted } from '../ui';
import { AGENT_DIR, sedge } from './connectors';

type Installed = {
    name: string;
    description: string;
    version: string | null;
    kind: 'package' | 'file';
    source: string;
};
type Hit = { name: string; description: string; version: string; publisher: string; date?: string };

const installed = signal<Installed[] | null>(null);
const hits = signal<Hit[]>([]);
const suggested = signal<Hit[]>([]);
const query = signal('');
const searching = signal(false);
/** What the results are for, so "nothing found" is only said once it was looked for. */
const searched = signal('');
const searchError = signal('');
const removing = signal<string | null>(null);
/** The package the user pressed Install on, waiting for them to confirm. */
const confirming = signal<string | null>(null);
const installing = signal<string | null>(null);
const installError = signal<{ name: string; message: string } | null>(null);

/** Installs a pi package into pi's agent folder (what `sedge pi install` does): its npm name, or a source. */
export async function install(name: string) {
    confirming.set(null);
    installing.set(name);
    installError.set(null);
    try {
        const r = await sedge(['pi', 'install', pastedSource(name) ?? `npm:${name}`], 300_000);
        if (r.code !== 0)
            installError.set({
                name,
                message: (r.stderr || r.stdout).trim().split('\n').pop() ?? 'It failed.',
            });
        await loadExtensions();
    } finally {
        installing.set(null);
    }
}

async function npmSearch(text: string, size = 12): Promise<Hit[]> {
    const q = encodeURIComponent(`keywords:pi-package ${text}`.trim());
    // With no words, the most used: a wider look, then the most downloaded this week.
    const popular = !text.trim();
    const res = await fetch(
        `https://registry.npmjs.org/-/v1/search?text=${q}&size=${popular ? 40 : size}`,
    );
    const body = (await res.json()) as {
        objects: Array<{
            downloads?: { weekly?: number };
            package: {
                name: string;
                description?: string;
                version: string;
                date?: string;
                publisher?: { username?: string };
            };
        }>;
    };
    const objects = popular
        ? [...body.objects]
              .sort((a, b) => (b.downloads?.weekly ?? 0) - (a.downloads?.weekly ?? 0))
              .slice(0, size)
        : body.objects;
    return objects.map((o) => ({
        name: o.package.name,
        description: o.package.description ?? '',
        version: o.package.version,
        publisher: o.package.publisher?.username ?? 'npm',
        date: o.package.date,
    }));
}

/** First lines of a file's leading comment: what a loose extension says it does. */
async function describeFile(path: string) {
    const head = new TextDecoder().decode(Paths.readBytes(path, 600) ?? new Uint8Array(0));
    const m = /\/\*\*?\s*\n?\s*\*?\s*([^\n]+)/.exec(head);
    return m?.[1]?.replace(/\*\/$/, '').trim() ?? '';
}

export async function loadExtensions() {
    const list: Installed[] = [];
    // pi's own settings first: instant, where `pi list` loads pi. It's asked only when they can't be read.
    const settings = Paths.readBytes(`${AGENT_DIR}/settings.json`, 1_000_000);
    const sources = settings
        ? settingsPackages(new TextDecoder().decode(settings))
        : listedPackages((await sedge(['pi', 'list'], 60_000).catch(() => null))?.stdout ?? '');
    for (const source of sources) {
        const name = packageName(source);
        const pkg = Paths.readBytes(`${AGENT_DIR}/npm/node_modules/${name}/package.json`, 100_000);
        const meta = pkg
            ? (JSON.parse(new TextDecoder().decode(pkg)) as {
                  description?: string;
                  version?: string;
              })
            : {};
        list.push({
            name,
            description: meta.description ?? '',
            version: meta.version ?? null,
            kind: 'package',
            source,
        });
    }
    for (const f of Paths.list(`${AGENT_DIR}/extensions`).filter((f) => /\.(ts|js|mjs)$/.test(f)))
        list.push({
            name: f.replace(/\.(ts|js|mjs)$/, ''),
            description: await describeFile(`${AGENT_DIR}/extensions/${f}`),
            version: null,
            kind: 'file',
            source: `${AGENT_DIR}/extensions/${f}`,
        });
    installed.set(list);
    if (!suggested().length)
        void npmSearch('', 3).then(
            (hits) => suggested.set(hits),
            () => undefined,
        );
}

async function search() {
    searching.set(true);
    searchError.set('');
    try {
        const pasted = pastedSource(query());
        hits.set(
            pasted
                ? [
                      {
                          name: pasted,
                          description: 'Installs from where you pasted.',
                          version: '',
                          publisher: '',
                      },
                  ]
                : query().trim()
                  ? await npmSearch(query())
                  : [],
        );
        searched.set(query().trim());
    } catch {
        hits.set([]);
        searchError.set(
            "The package list couldn't be reached. Check your connection and try again.",
        );
    } finally {
        searching.set(false);
    }
}

async function remove(e: Installed) {
    removing.set(e.name);
    try {
        if (e.kind === 'package') await sedge(['pi', 'remove', e.source], 60_000);
        else await sh(['rm', e.source]);
        await loadExtensions();
    } finally {
        removing.set(null);
    }
}

function Row(props: {
    first: boolean;
    icon: 'package' | 'file';
    title: string;
    meta: string;
    line: string;
    right: any;
    /** Under the row: a confirmation, or why it failed. */
    below?: any;
}) {
    return (
        <View
            style={{
                paddingHorizontal: S.lg,
                paddingVertical: S.md,
                gap: S.sm,
                borderTopWidth: props.first ? 0 : 1,
                borderColor: C().border,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View
                    style={{
                        width: z(32),
                        height: z(32),
                        borderRadius: R.sm,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: C().sunken,
                        flexShrink: 0,
                    }}
                >
                    <Icon
                        name={props.icon === 'file' ? 'file' : 'sliders'}
                        size={15}
                        color={C().fg2}
                    />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: S.sm }}>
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
                            {props.title}
                        </Text>
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.meta}</Text>
                    </View>
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: C().fg2,
                            numberOfLines: 2,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {props.line}
                    </Text>
                </View>
                {props.right}
            </View>
            {props.below}
        </View>
    );
}

function HitRow(props: { h: () => Hit; first: () => boolean }) {
    return (
        <Row
            first={props.first()}
            icon="package"
            title={props.h().name}
            meta={[props.h().version, props.h().publisher].filter(Boolean).join(' · ')}
            line={props.h().description || 'No description.'}
            right={
                <Button
                    label={installing() === props.h().name ? 'Installing…' : 'Install'}
                    disabled={!!installing() || isInstalled(props.h().name)}
                    onPress={() => confirming.set(props.h().name)}
                />
            }
            below={
                <>
                    <If when={confirming() === props.h().name}>
                        <View
                            style={{
                                gap: S.sm,
                                padding: S.sm + 2,
                                borderRadius: R.sm,
                                backgroundColor: C().sunken,
                            }}
                        >
                            <Text style={{ fontSize: T.meta, color: C().fg }}>
                                {`Install ${props.h().name}${props.h().publisher ? ` ${props.h().version} by ${props.h().publisher}` : ''}? It runs its own code in your chats, with the access they have. New chats load it.`}
                            </Text>
                            <View style={{ flexDirection: 'row', gap: S.sm }}>
                                <Button
                                    label="Install"
                                    tone="primary"
                                    onPress={() => void install(props.h().name)}
                                />
                                <Button label="Cancel" onPress={() => confirming.set(null)} />
                            </View>
                        </View>
                    </If>
                    <If when={installError()?.name === props.h().name}>
                        <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                            {`Not installed: ${installError()?.message ?? ''}`}
                        </Text>
                    </If>
                </>
            }
        />
    );
}

const isInstalled = (name: string) =>
    (installed() ?? []).some((e) => e.name === packageName(name) || e.source === name);

const card = () =>
    ({
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.md,
        backgroundColor: C().raised,
    }) as const;

export function Extensions() {
    void loadExtensions();
    return (
        <View style={{ gap: S.xl }}>
            <View style={{ gap: S.sm }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg2 }}>Installed</Text>
                <If when={installed() === null}>
                    <Muted>Looking…</Muted>
                </If>
                <If when={installed()?.length === 0}>
                    <View style={{ ...card(), padding: S.lg, gap: S.md }}>
                        <Text style={{ fontSize: T.ui, color: C().fg }}>No extensions yet.</Text>
                        <Muted>A few people use often:</Muted>
                        <View style={card()}>
                            <Each of={suggested()} key={(h: Hit) => h.name}>
                                {(h, i) => <HitRow h={h} first={() => i() === 0} />}
                            </Each>
                        </View>
                    </View>
                </If>
                <If when={(installed()?.length ?? 0) > 0}>
                    <View style={card()}>
                        <Each of={installed() ?? []} key={(e: Installed) => e.source}>
                            {(e, i) => (
                                <Row
                                    first={i() === 0}
                                    icon={e().kind}
                                    title={e().name}
                                    meta={[
                                        e().version ? `v${e().version}` : '',
                                        e().kind === 'file'
                                            ? 'a file in your extensions folder'
                                            : 'package',
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    line={e().description || 'No description.'}
                                    right={
                                        <View
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: S.sm,
                                            }}
                                        >
                                            <View
                                                style={{
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    gap: z(4),
                                                    paddingHorizontal: S.sm,
                                                    height: z(22),
                                                    borderRadius: R.round(z(22)),
                                                    backgroundColor: SEDGE_DIM,
                                                }}
                                            >
                                                <View
                                                    style={{
                                                        width: z(6),
                                                        height: z(6),
                                                        borderRadius: R.round(z(6)),
                                                        backgroundColor: SEDGE,
                                                    }}
                                                />
                                                <Text style={{ fontSize: z(11), color: SEDGE }}>
                                                    On
                                                </Text>
                                            </View>
                                            <Button
                                                label={
                                                    removing() === e().name ? 'Removing…' : 'Remove'
                                                }
                                                tone="danger"
                                                disabled={!!removing()}
                                                onPress={() => void remove(e())}
                                            />
                                        </View>
                                    }
                                />
                            )}
                        </Each>
                    </View>
                </If>
            </View>
            <View style={{ gap: S.sm }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg2 }}>Find more</Text>
                <View
                    style={{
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
                        onSubmit={() => void search()}
                        submitBehavior="submit"
                        placeholder="Search pi packages: web search, review, memory…"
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
                    <If when={searching()}>
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>Searching…</Text>
                    </If>
                </View>
                <If when={installError() && !hits().some((h) => h.name === installError()!.name)}>
                    <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                        {`${installError()?.name ?? ''} wasn't installed: ${installError()?.message ?? ''}`}
                    </Text>
                </If>
                <If when={hits().length > 0}>
                    <View style={card()}>
                        <Each of={hits()} key={(h: Hit) => h.name}>
                            {(h, i) => <HitRow h={h} first={() => i() === 0} />}
                        </Each>
                    </View>
                </If>
                <If when={query().trim() && !searching() && hits().length === 0}>
                    <Muted>
                        {searchError() ||
                            (searched() === query().trim()
                                ? `Nothing found for “${searched()}”. You can also paste a package's npm: or git: address.`
                                : 'Press Return to search.')}
                    </Muted>
                </If>
            </View>
        </View>
    );
}

/** DEV: a search, for the dev command file. */
/** DEV: shows the confirmation for a package, or installs it, as the buttons do. */
export function devInstall(cmd: { confirm?: string; install?: string }) {
    if (cmd.confirm)
        confirming.set(cmd.confirm === '__first__' ? (hits()[0]?.name ?? null) : cmd.confirm);
    if (cmd.install) void install(cmd.install);
}

export function searchFor(text: string) {
    query.set(text);
    void search();
}
