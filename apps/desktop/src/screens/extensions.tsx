// Connectors › Extensions: what extends sedge's chats (pi extensions and pi packages), as
// installed in the agent folder (`pi list` for packages, the extensions folder for loose files),
// and the pi package registry to find more: npm packages with the `pi-package` keyword (pi has no
// search of its own; pi.dev/packages lists the same). Installing from the app isn't wired yet.
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from '../glyphs';
import { Paths } from 'sedge-native';
import { sh } from '../projects';
import { C, R, S, SEDGE, SEDGE_DIM, T, z } from '../theme';
import { Button, Muted, tip } from '../ui';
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
const removing = signal<string | null>(null);
const INSTALL_OFF =
    "Installing from the app isn't ready yet: run sedge pi install npm:<name> in Terminal";

async function npmSearch(text: string, size = 12): Promise<Hit[]> {
    const q = encodeURIComponent(`keywords:pi-package ${text}`.trim());
    const res = await fetch(`https://registry.npmjs.org/-/v1/search?text=${q}&size=${size}`);
    const body = (await res.json()) as {
        objects: Array<{
            package: {
                name: string;
                description?: string;
                version: string;
                date?: string;
                publisher?: { username?: string };
            };
        }>;
    };
    return body.objects.map((o) => ({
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
    const p = await sedge(['pi', 'list'], 60_000).catch(() => null);
    for (const line of (p?.stdout ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('No packages'))) {
        const source = line.split(/\s+/)[0]!;
        const name = source.replace(/^npm:/, '').replace(/@[\d.]+.*$/, '');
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
    try {
        hits.set(query().trim() ? await npmSearch(query()) : []);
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
}) {
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                paddingHorizontal: S.lg,
                paddingVertical: S.md,
                borderTopWidth: props.first ? 0 : 1,
                borderColor: C().border,
            }}
        >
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
                <Icon name={props.icon === 'file' ? 'file' : 'sliders'} size={15} color={C().fg2} />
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
    );
}

function HitRow(props: { h: () => Hit; first: () => boolean }) {
    return (
        <Row
            first={props.first()}
            icon="package"
            title={props.h().name}
            meta={`${props.h().version} · ${props.h().publisher}`}
            line={props.h().description || 'No description.'}
            right={
                <View tooltip={tip(INSTALL_OFF)}>
                    <Button label="Install" disabled onPress={() => undefined} />
                </View>
            }
        />
    );
}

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
            <Text style={{ fontSize: T.body, lineHeight: z(21), color: C().fg2 }}>
                Extensions add to sedge's chats: commands like /review, tools like web search, a
                status line, how it compacts long chats. They're pi packages, shared by the app and
                the sedge command.
            </Text>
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
                                                    borderRadius: z(11),
                                                    backgroundColor: SEDGE_DIM,
                                                }}
                                            >
                                                <View
                                                    style={{
                                                        width: z(6),
                                                        height: z(6),
                                                        borderRadius: z(3),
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
                <If when={hits().length > 0}>
                    <View style={card()}>
                        <Each of={hits()} key={(h: Hit) => h.name}>
                            {(h, i) => <HitRow h={h} first={() => i() === 0} />}
                        </Each>
                    </View>
                </If>
                <If when={query().trim() && !searching() && hits().length === 0}>
                    <Muted>Press Return to search.</Muted>
                </If>
            </View>
        </View>
    );
}

/** DEV: a search, for the dev command file. */
export function searchFor(text: string) {
    query.set(text);
    void search();
}
