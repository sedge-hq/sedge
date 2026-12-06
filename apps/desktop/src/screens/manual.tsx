// The manual, in the app: a docs reader over the same parts the agents' `manual` tool and
// `sedge manual` use (`sedge manual --json`, packages/core manual-reader.ts). The nav groups the
// pages as the docs site does; a page reads with its outline ("On this page"), typography for
// reading, code with a copy button, tables, the docs' screenshots, links between pages opening
// here, and Previous and Next. Search replaces the nav with results grouped by page, the words
// highlighted. It opens on the page read last, else the introduction.
import { colorScheme, Image, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { Input, TextView } from 'nsh/base';
import { DOCS_IMAGES } from '../docs-images.gen';
import { bindKeys } from '../keys';
import { highlight, linkTarget, sectionsOf, snippet } from '../manual-words';
import { key, prefs, setPref } from '../prefs';
import { openExternal, sedgeRun } from '../run';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Header, Muted } from '../ui';

type Toc = Array<{ title: string | null; pages: Array<{ id: string; title: string }> }>;
type Page = {
    id: string;
    title: string;
    full: string;
    section: string | null;
    outline: Array<{ id: string; title: string; depth: number }>;
    prev: { id: string; title: string } | null;
    next: { id: string; title: string } | null;
    url: string;
};
type Found = Array<{
    page: string;
    title: string;
    hits: Array<{ id: string; title: string; text: string }>;
}>;

const toc = signal<Toc>([]);
const page = signal<Page | null>(null);
const query = signal('');
const found = signal<Found | null>(null);
/** The highlighted search result, by its place in the flattened results. */
const picked = signal(0);
const problem = signal('');
/** Where each section of the open page starts in the reading pane, for the outline's jumps. */
const offsets: Record<string, number> = {};
const reader: { scroll?: ScrollRef; search?: { focus(): void } } = {};

async function ask<A>(q: string): Promise<A | null> {
    const r = await sedgeRun(['manual', '--json', ...(q.trim() ? [q.trim()] : [])], 20_000).catch(
        () => null,
    );
    if (!r || r.code !== 0) {
        problem.set((r?.stderr || r?.stdout || 'The manual could not be read.').trim());
        return null;
    }
    problem.set('');
    return JSON.parse(r.stdout) as A;
}

/** A page is being opened (so opening the Manual doesn't also open the last one read). */
let opening = false;

/** Opens a page, or a section of one (scrolled to); remembered as the page read last. */
let latest = 0;
export async function readPart(id: string) {
    opening = true;
    // Only the last page asked for opens, however the answers arrive.
    const mine = ++latest;
    const answer = await ask<{ page: Page | null }>(id);
    if (mine !== latest || !answer?.page) return;
    const same = page()?.id === answer.page.id;
    page.set(answer.page);
    setPref('manualPage', answer.page.id);
    const target = answer.page.section;
    // After the page has laid out its sections.
    setTimeout(
        () => reader.scroll?.scrollTo({ y: target ? (offsets[target] ?? 0) : 0, animated: same }),
        same ? 0 : 120,
    );
}

/** Searches the manual: results replace the nav, grouped by page. Empty clears. */
export async function searchManual(q: string) {
    query.set(q);
    picked.set(0);
    if (!q.trim()) return found.set(null);
    const answer = await ask<{ byPage?: Found; page?: Page }>(q);
    if (answer?.page) {
        found.set(null);
        page.set(answer.page);
        return;
    }
    found.set(answer?.byPage ?? []);
}

const flat = () => (found() ?? []).flatMap((g) => g.hits);

function NavGroup(props: { group: Toc[number] }) {
    // The pages before the first group (the introduction) have no heading of their own.
    const title = props.group.title ?? '';
    const closed = () => (prefs().manualClosed ?? []).includes(title);
    const toggle = () =>
        setPref(
            'manualClosed',
            closed()
                ? (prefs().manualClosed ?? []).filter((t) => t !== title)
                : [...(prefs().manualClosed ?? []), title],
        );
    return (
        <View style={{ gap: z(1), marginBottom: S.sm }}>
            <If when={title}>
                <View
                    role="button"
                    onPress={toggle}
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.xs,
                        paddingHorizontal: S.sm,
                        paddingVertical: z(4),
                    }}
                >
                    <Text style={{ flex: 1, fontSize: T.meta, fontWeight: '600', color: C().fg2 }}>
                        {title}
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>{closed() ? '›' : '⌄'}</Text>
                </View>
            </If>
            <If when={!title || !closed()}>
                <Each of={props.group.pages} key={(p: Toc[number]['pages'][number]) => p.id}>
                    {(p) => (
                        <View
                            role="button"
                            onPress={() => void readPart(p().id)}
                            style={{
                                paddingHorizontal: S.sm,
                                paddingVertical: z(5),
                                borderRadius: R.sm,
                                backgroundColor:
                                    page()?.id === p().id ? C().selected : 'transparent',
                            }}
                        >
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    color: page()?.id === p().id ? C().fg : C().fg2,
                                    fontWeight: page()?.id === p().id ? '600' : '400',
                                }}
                            >
                                {p().title}
                            </Text>
                        </View>
                    )}
                </Each>
            </If>
        </View>
    );
}

/** A search result's line with the searched words highlighted. */
function Snippet(props: { text: string }) {
    return (
        <Text style={{ fontSize: T.meta, color: C().fg2, numberOfLines: 2 }}>
            {highlight(snippet(props.text), query()).map((piece) =>
                piece.hit ? (
                    <Text style={{ color: C().fg, fontWeight: '600' }}>{piece.text}</Text>
                ) : (
                    piece.text
                ),
            )}
        </Text>
    );
}

function Results() {
    return (
        <View style={{ gap: S.sm }}>
            <If when={flat().length === 0}>
                <Muted>{`Nothing in the manual matches "${query()}".`}</Muted>
            </If>
            <Each of={found() ?? []} key={(g: Found[number]) => g.page}>
                {(g) => (
                    <View style={{ gap: z(2) }}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                fontWeight: '600',
                                color: C().fg2,
                                paddingHorizontal: S.sm,
                            }}
                        >
                            {g().title}
                        </Text>
                        <Each of={g().hits} key={(h: Found[number]['hits'][number]) => h.id}>
                            {(h) => {
                                const index = () => flat().findIndex((x) => x.id === h().id);
                                return (
                                    <View
                                        role="button"
                                        onPress={() => void readPart(h().id)}
                                        style={{
                                            padding: S.sm,
                                            borderRadius: R.sm,
                                            gap: z(2),
                                            backgroundColor:
                                                index() === picked() ? C().selected : 'transparent',
                                        }}
                                    >
                                        <Text style={{ fontSize: T.ui, color: C().fg }}>
                                            {h().title.replace(/`/g, '')}
                                        </Text>
                                        <Snippet text={h().text} />
                                    </View>
                                );
                            }}
                        </Each>
                    </View>
                )}
            </Each>
        </View>
    );
}

/**
 * A docs image: a screenshot bundled with the app, else its description. A picture the docs give
 * in two themes (`-dark`, `-light`) shows the one for the app's.
 */
function DocImage(props: { src: string; alt?: string }) {
    const file = props.src.split('/').pop() ?? '';
    const asset = DOCS_IMAGES[file];
    const other = colorScheme() === 'dark' ? '-light.' : '-dark.';
    if (file.includes(other)) return null;
    return (
        <If when={asset} else={<Muted>{props.alt ?? file}</Muted>}>
            <Image
                src={asset!}
                accessibilityLabel={props.alt}
                style={{ width: '100%', aspectRatio: 1.6, borderRadius: R.md }}
            />
        </If>
    );
}

/** The open page: its outline, its sections (so the outline can scroll to one), Previous and Next. */
function Reading() {
    const p = () => page()!;
    const follow = (url: string) => {
        const target = linkTarget(url, p().id);
        if (target.kind === 'external') void openExternal(target.url);
        else void readPart(target.id);
    };
    return (
        <View style={{ width: '100%', maxWidth: z(700), gap: S.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: S.md }}>
                <Text style={{ flex: 1, fontSize: z(26), fontWeight: '700', color: C().fg }}>
                    {p().title}
                </Text>
                <View role="link" onPress={() => void openExternal(p().url)}>
                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>Open on sedge.sh ↗</Text>
                </View>
            </View>
            <If when={p().outline.length > 1}>
                <View
                    style={{
                        gap: z(3),
                        padding: S.md,
                        borderRadius: R.md,
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg2 }}>
                        On this page
                    </Text>
                    <Each of={p().outline} key={(o: Page['outline'][number]) => o.id}>
                        {(o) => (
                            <View
                                role="link"
                                onPress={() =>
                                    reader.scroll?.scrollTo({
                                        y: offsets[o().id] ?? 0,
                                        animated: true,
                                    })
                                }
                                style={{ paddingLeft: (o().depth - 1) * 14 }}
                            >
                                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                    {o().title.replace(/`/g, '')}
                                </Text>
                            </View>
                        )}
                    </Each>
                </View>
            </If>
            <Each
                of={sectionsOf(p().full, p().id)}
                key={(s: { id: string; markdown: string }) => s.id}
            >
                {(s) => (
                    <View onLayout={(e) => (offsets[s().id] = e.bounds.origin.y)}>
                        <TextView
                            markdown={s().markdown}
                            selectable
                            links="report"
                            onLinkPress={(e) => follow(e.url)}
                            codeBlockActions={[{ id: 'copy' }]}
                            renderImage={(image) => <DocImage src={image.src} alt={image.alt} />}
                            styles={{
                                root: { fontSize: T.body, lineHeight: z(24), color: C().fg },
                                paragraph: { marginBottom: z(12) },
                                heading2: {
                                    fontSize: z(20),
                                    fontWeight: '700',
                                    marginTop: z(18),
                                    marginBottom: z(8),
                                },
                                heading3: {
                                    fontSize: z(16),
                                    fontWeight: '600',
                                    marginTop: z(14),
                                    marginBottom: z(6),
                                },
                            }}
                        />
                    </View>
                )}
            </Each>
            <View
                style={{
                    flexDirection: 'row',
                    gap: S.md,
                    borderTopWidth: 1,
                    borderColor: C().border,
                    paddingTop: S.lg,
                    marginBottom: S.xl,
                }}
            >
                <View style={{ flex: 1 }}>
                    <If when={p().prev}>
                        <View role="link" onPress={() => void readPart(p().prev!.id)}>
                            <Text style={{ fontSize: T.meta, color: C().fg3 }}>Previous</Text>
                            <Text style={{ fontSize: T.ui, color: SEDGE }}>
                                {`← ${p().prev?.title ?? ''}`}
                            </Text>
                        </View>
                    </If>
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <If when={p().next}>
                        <View
                            role="link"
                            onPress={() => void readPart(p().next!.id)}
                            style={{ alignItems: 'flex-end' }}
                        >
                            <Text style={{ fontSize: T.meta, color: C().fg3 }}>Next</Text>
                            <Text style={{ fontSize: T.ui, color: SEDGE }}>
                                {`${p().next?.title ?? ''} →`}
                            </Text>
                        </View>
                    </If>
                </View>
            </View>
        </View>
    );
}

export function Manual() {
    if (!toc().length) void ask<{ toc: Toc }>('').then((answer) => answer && toc.set(answer.toc));
    if (!page() && !opening) void readPart(prefs().manualPage ?? 'index');
    // Search from anywhere on the page: / or Ctrl/⌘F; in the results ↑↓ and Return, Esc clears.
    bindKeys({ '/': () => reader.search?.focus() }, { when: 'notEditing' });
    bindKeys(
        {
            'mod+f': () => reader.search?.focus(),
            up: () => found() && picked.set(Math.max(0, picked() - 1)),
            down: () => found() && picked.set(Math.min(flat().length - 1, picked() + 1)),
            escape: () => found() && void searchManual(''),
        },
        { when: 'always' },
    );
    return (
        <View style={{ flex: 1 }}>
            <Header title={page()?.title ?? 'Manual'} />
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <View style={{ width: z(250), borderRightWidth: 1, borderColor: C().border }}>
                    <View style={{ padding: S.md, paddingBottom: S.sm }}>
                        <Input
                            ref={(r) => (reader.search = r as unknown as { focus(): void })}
                            value={query()}
                            onChange={({ value }) => void searchManual(value)}
                            onSubmit={() => {
                                const hit = flat()[picked()];
                                if (hit) void readPart(hit.id);
                            }}
                            submitBehavior="submit"
                            placeholder={`Search the manual (${key('mod+f')})`}
                            style={{
                                fontSize: T.ui,
                                paddingHorizontal: S.sm + 2,
                                height: z(30),
                                borderWidth: 1,
                                borderColor: C().border,
                                borderRadius: R.sm,
                                color: C().fg,
                                backgroundColor: C().sunken,
                                placeholderColor: C().fg3,
                            }}
                        />
                    </View>
                    <If when={problem()}>
                        <View style={{ paddingHorizontal: S.md }}>
                            <Text style={{ fontSize: T.meta, color: DANGER }}>{problem()}</Text>
                        </View>
                    </If>
                    <Scroll style={{ flex: 1 }}>
                        <View style={{ paddingHorizontal: S.sm, paddingBottom: S.md }}>
                            <If
                                when={found()}
                                else={
                                    <Each of={toc()} key={(g: Toc[number]) => g.title ?? ''}>
                                        {(g) => <NavGroup group={g()} />}
                                    </Each>
                                }
                            >
                                <Results />
                            </If>
                        </View>
                    </Scroll>
                </View>
                <Scroll ref={(r) => (reader.scroll = r)} style={{ flex: 1 }}>
                    <View style={{ alignItems: 'center', padding: S.xl }}>
                        <If when={page()} else={<Muted>Opening the manual…</Muted>}>
                            <Reading />
                        </If>
                    </View>
                </Scroll>
            </View>
        </View>
    );
}
