// A dashboard: apps as tiles on a grid of square cells, 48 columns wide (dashboard-grid.ts). Drag a tile by its header
// to move it and by its corner to resize it; the others make room as you go, and the layout is saved
// when you let go. Each tile is its app's page in the tile view (app-view.tsx), live. Add a tile from
// your apps, or ask sedge beside it for one it makes ("a tile with my open PRs, every 5 minutes").
import {
    Canvas,
    computed,
    effect,
    Scroll,
    signal,
    Text,
    untracked,
    View,
    type LayoutAnimationAnimation,
    type Signal,
    type ViewRef,
} from 'nsh';
import { AlertDialog, Input } from 'nsh/base';
import { Menu, type MenuItem } from 'nsh/desktop';
import { AppView, reloadApp } from '../app-view';
import {
    appOf,
    apps,
    dashboards,
    dashboardPage,
    loadApps,
    openApp,
    openDashboard,
    saveDashboard,
    type AppEntry,
    type Dashboard,
    emojiOf,
} from '../apps';
import { showToast } from '../chatmeta';
import {
    addTile,
    type Cell,
    COLUMNS,
    DEFAULT_SIZE,
    moveTile,
    removeTile,
    resizeTile,
    rowsOf,
} from '../dashboard-grid';
import { Backdrop, BackgroundPopup, inkFor, PatternLayer } from '../dashboard-background';
import { holding } from '../drag';
import { chooseOption } from '../modelpicker';
import { Popup } from '../popup';
import { screen } from '../shell';
import { daemon, failure } from '../store';
import { C, R, S, T, z, SEDGE_DIM, SEDGE_EDGE } from '../theme';
import { chooseLook } from '../look-sheet';
import { Button, Header, IconButton, Muted, tip } from '../ui';
import { SidePanel } from '../side-panel';
import { AskPanel, draftIn } from './workflow-chat';

/** Ask sedge is open beside dashboards. */
const asking = signal(false);
/** The dashboard whose Background… is open, from its menu or the sidebar's. */
const backgroundFor = signal<string | null>(null);

/** Opens a dashboard with Ask sedge beside it. */
export function askAboutDashboard(name: string) {
    openDashboard(name);
    asking.set(true);
}

/** Opens a dashboard and its Background…. */
export function chooseBackground(name: string) {
    openDashboard(name);
    backgroundFor.set(name);
}

/** Takes a dashboard away; its apps stay. */
export const removeDashboard = (name: string) =>
    void AlertDialog.show({
        title: `Delete “${dashboards()[name]?.title ?? name}”?`,
        description: "Its apps stay, in Apps. This can't be undone.",
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'delete', label: 'Delete', role: 'destructive' },
        ],
    })
        .then(({ action }) =>
            action === 'delete' ? daemon.call('RemoveDashboard', { name }) : null,
        )
        .then(async (done) => {
            if (done === null) return;
            await loadApps();
            if (screen() === dashboardPage(name)) screen.set('overview');
        })
        .catch((e) => showToast(failure(e)));

/** Gives a dashboard a new title. */
export const renameDashboard = (name: string, title: string) => {
    const board = dashboards()[name];
    if (board) void saveDashboard(name, { ...board, title }).catch((e) => showToast(failure(e)));
};

/** Reads the dashboard again and starts each of its tiles' pages from scratch. */
export function reloadDashboard(name: string) {
    void loadApps();
    for (const app of new Set((dashboards()[name]?.tiles ?? []).map((t) => t.app))) reloadApp(app);
}
/** Between cells, in points. Cells are square: a row is as tall as a column is wide. */
const GAP = 6;
const PAD = 16;

const INTERVALS = [
    ['30s', 'Every 30 seconds'],
    ['1m', 'Every minute'],
    ['5m', 'Every 5 minutes'],
    ['15m', 'Every 15 minutes'],
    ['1h', 'Every hour'],
    ['6h', 'Every 6 hours'],
    ['1d', 'Once a day'],
] as const;

const context = (name: string, board: Dashboard | undefined) =>
    `[Context: the dashboard "${board?.title ?? name}" (${name}) is open. Its tiles: ${JSON.stringify(board?.tiles ?? [])}. The apps there are: ${
        apps()
            .map((a) => `${a.name} ("${a.entry.title}")`)
            .join(', ') || 'none yet'
    }. Answer what the user says, and change the dashboard only when they ask for that. To add a tile, make an app with save_app (following the sedge-apps skill; sidebar false if it only lives here, and a size), then save_dashboard "${name}" with it added where it fits (a grid of square cells 48 columns wide, about 25 points each; a half-width tile is w 24). To change a tile, change its app.]`;

/** Sets how often an app's MCP sources are asked: its entry, saved again. */
async function setEvery(app: string, every: string) {
    const read = await daemon.call<{ entry: AppEntry; html: string }>('App', { name: app });
    const entry: AppEntry = {
        ...read.entry,
        sources: read.entry.sources?.map((s) => (s.kind === 'mcp' ? { ...s, every } : s)),
    };
    await daemon.call('SaveApp', { name: app, entry, html: read.html });
    await loadApps();
}

export function DashboardScreen(props: { name: string; active?: () => boolean }) {
    const active = () => props.active?.() ?? true;
    const board = () => dashboards()[props.name];
    const place = `dashboard:${props.name}`;
    const width = signal(0);
    const height = signal(0);
    /** The layout while a tile moves or resizes: shown live, saved when it's let go. */
    const preview = signal<Cell[] | null>(null);
    /** The tile being dragged, and where the pointer has it. */
    const dragging = signal<{
        index: number;
        left: number;
        top: number;
        w?: number;
        h?: number;
    } | null>(null);
    const renaming = signal(false);
    const title = signal('');

    const tiles = () => preview() ?? board()?.tiles ?? [];
    // A 12-point minimum used to put the last columns beyond the right edge with no
    // horizontal scroll. Keep the saved grid intact when the reading pane gets narrow.
    const arrange = signal(false);
    const narrow = () => width() < z(680);
    const stack = computed(() => {
        if (!narrow() || (arrange() && width() >= 420)) return null;
        const positions = new Map<string, { top: number; height: number }>();
        let top = PAD;
        for (const tile of [...tiles()].sort((a, b) => a.y - b.y || a.x - b.x)) {
            const h = Math.max(z(200), Math.min(z(560), tile.h * z(19)));
            positions.set(tile.app, { top, height: h });
            top += h + S.md;
        }
        return { positions, height: top + PAD, width: Math.max(0, width() - PAD * 2) };
    });
    const cell = () => Math.max(1, (width() - PAD * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
    const leftOf = (x: number) => PAD + x * (cell() + GAP);
    const topOf = (y: number) => PAD + y * (cell() + GAP);
    const span = (n: number, unit: number) => n * unit + (n - 1) * GAP;

    const save = (next: Cell[]) => {
        const current = board();
        if (!current) return;
        void saveDashboard(props.name, { ...current, tiles: next }).catch((e) =>
            showToast(failure(e)),
        );
    };

    const add = () =>
        chooseOption(
            'Add a tile',
            [
                ...apps().map((a) => ({
                    value: a.name,
                    label: a.entry.title,
                    detail:
                        a.entry.description ?? (a.entry.sidebar === false ? 'A tile' : 'An app'),
                })),
                {
                    value: '\u0000ask',
                    label: 'Ask sedge for a new one',
                    detail: 'Say what it should show',
                },
            ],
            null,
            (pick) => {
                if (pick === '\u0000ask') {
                    draftIn(place, 'Add a tile that shows ');
                    asking.set(true);
                    return;
                }
                const size = appOf(pick)?.entry.size ?? DEFAULT_SIZE;
                save(addTile(tiles(), pick, size.w, size.h));
            },
        );

    /** What a tile needs of the board: where cells are, the live layout, and saving it. */
    const grid: Grid = {
        stack,
        cell,
        leftOf,
        topOf,
        span,
        tiles,
        dragging,
        preview,
        save,
        ask: (text) => (draftIn(place, text), asking.set(true)),
    };

    const tileMenu = (index: number): MenuItem[] => {
        const tile = tiles()[index]!;
        const app = appOf(tile.app);
        const polled = app?.entry.sources?.some((s) => s.kind === 'mcp');
        return [
            { label: 'Open in a tab', onSelect: () => openApp(tile.app) },
            ...(polled
                ? [
                      {
                          label: 'Refresh now',
                          onSelect: () => {
                              for (const s of app!.entry.sources ?? [])
                                  if (s.kind === 'mcp')
                                      void daemon
                                          .call('AppCall', {
                                              app: tile.app,
                                              method: 'refresh',
                                              args: { id: s.id },
                                          })
                                          .catch((e) => showToast(failure(e)));
                          },
                      },
                      {
                          label: 'Refresh every',
                          onSelect: () => {
                              const now = app!.entry.sources!.find((s) => s.kind === 'mcp') as
                                  | { every: string }
                                  | undefined;
                              chooseOption(
                                  `How often ${app!.entry.title} asks for new data`,
                                  INTERVALS.map(([value, label]) => ({ value, label, detail: '' })),
                                  now?.every ?? null,
                                  (every) =>
                                      void setEvery(tile.app, every).catch((e) =>
                                          showToast(failure(e)),
                                      ),
                              );
                          },
                      },
                  ]
                : []),
            {
                label: 'Change it with sedge',
                onSelect: () => {
                    draftIn(place, `Change the ${app?.entry.title ?? tile.app} tile: `);
                    asking.set(true);
                },
            },
            { type: 'separator' },
            { label: 'Remove from dashboard', onSelect: () => save(removeTile(tiles(), index)) },
        ];
    };

    return (
        <View style={{ flex: 1 }}>
            <Header
                back={{ label: 'All apps and dashboards', onPress: () => screen.set('apps') }}
                title={board()?.title ?? props.name}
                glyph={emojiOf(board()?.icon)}
                glyphColor={board()?.color}
                icon="gauge"
                onGlyph={() => chooseLook('dashboard', props.name)}
                onRename={(title) => renameDashboard(props.name, title)}
                summary={board()?.description}
                onSummary={(description) =>
                    void saveDashboard(props.name, { ...board()!, description }).catch((e) =>
                        showToast(failure(e)),
                    )
                }
            >
                <View tooltip={tip('Reload the dashboard and its tiles')}>
                    <IconButton
                        name="retry"
                        label="Reload the dashboard"
                        onPress={() => reloadDashboard(props.name)}
                    />
                </View>
                <Button label="Add tile" icon="plus" onPress={add} />
                <Button
                    label="Ask sedge"
                    icon="sparkle"
                    tone={asking() ? 'primary' : 'plain'}
                    onPress={() => asking.set(!asking())}
                />
                <Button
                    label="More"
                    icon="more"
                    onPress={() =>
                        void Menu.popup([
                            ...(narrow() && width() >= 420
                                ? [
                                      {
                                          label: arrange() ? 'Stack tiles' : 'Arrange tiles',
                                          onSelect: () => arrange.set(!arrange()),
                                      },
                                  ]
                                : []),
                            {
                                label: 'Background',
                                onSelect: () => backgroundFor.set(props.name),
                            },
                            {
                                label: 'Rename',
                                onSelect: () => (
                                    title.set(board()?.title ?? ''),
                                    renaming.set(true)
                                ),
                            },
                            { type: 'separator' },
                            {
                                label: 'Remove dashboard',
                                onSelect: () => removeDashboard(props.name),
                            },
                        ])
                    }
                />
            </Header>
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <View
                    style={{ flex: 1, minWidth: 0 }}
                    onLayout={(e) => {
                        if (!active() || !e.bounds.size.width || !e.bounds.size.height) return;
                        width.set(e.bounds.size.width);
                        height.set(e.bounds.size.height);
                    }}
                >
                    <Backdrop background={() => board()?.background} />
                    <If
                        when={board()}
                        else={
                            <View
                                style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
                            >
                                <Muted>{`There's no dashboard called ${props.name}.`}</Muted>
                            </View>
                        }
                    >
                        <If when={tiles().length === 0}>
                            <View
                                style={{
                                    flex: 1,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: S.sm,
                                    padding: S.xl,
                                }}
                            >
                                <Text
                                    style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}
                                >
                                    No tiles yet
                                </Text>
                                <Muted>
                                    Add one of your apps, or ask sedge for one: "my open PRs, every
                                    5 minutes", "today's events from my calendar", "a to-do list".
                                </Muted>
                                <View style={{ flexDirection: 'row', gap: S.sm, marginTop: S.sm }}>
                                    <Button label="Add tile" icon="plus" onPress={add} />
                                    <Button
                                        label="Ask sedge"
                                        icon="sparkle"
                                        tone="primary"
                                        onPress={() => asking.set(true)}
                                    />
                                </View>
                            </View>
                        </If>
                        <If when={tiles().length > 0 && width() > 0}>
                            <ScrollGrid
                                height={Math.max(
                                    stack()?.height ?? topOf(rowsOf(tiles())) + PAD,
                                    height(),
                                )}
                            >
                                <PatternLayer
                                    pattern={() => board()?.background?.pattern}
                                    ink={() => inkFor(board()?.background?.fill)}
                                    columns={COLUMNS}
                                    rows={() =>
                                        Math.max(
                                            rowsOf(tiles()) + 1,
                                            Math.ceil(height() / (grid.cell() + GAP)) + 1,
                                        )
                                    }
                                    column={(n) => grid.leftOf(n) - GAP / 2}
                                    row={(n) => grid.topOf(n) - GAP / 2}
                                />
                                <If when={dragging()}>
                                    <Guides grid={grid} />
                                </If>
                                <Each of={tiles()} key={(t: Cell) => t.app}>
                                    {(tile, index) => (
                                        <Tile
                                            active={active}
                                            tile={tile}
                                            index={index}
                                            grid={grid}
                                            place={place}
                                            menu={() => tileMenu(index())}
                                        />
                                    )}
                                </Each>
                            </ScrollGrid>
                        </If>
                    </If>
                </View>
                <If when={active() && asking()}>
                    <SidePanel id="dashboard" width={380}>
                        <AskPanel
                            place={place}
                            context={() => context(props.name, board())}
                            intro={{
                                title: 'Fill this dashboard',
                                text: 'Describe the information you want to see. Sedge can add a tile or change one you already have.',
                                examples: [
                                    'My open PRs, refreshed every 5 minutes',
                                    "A chart of the ci signal's failures",
                                    "Today's calendar",
                                ],
                            }}
                            placeholder="Ask sedge for a tile"
                            onSettled={() => void loadApps()}
                        />
                    </SidePanel>
                </If>
            </View>
            <If when={active() && backgroundFor() === props.name}>
                <BackgroundPopup
                    dashboard={props.name}
                    background={() => board()?.background}
                    onChange={(background) => {
                        const b = board();
                        if (b)
                            void saveDashboard(props.name, { ...b, background }).catch((e) =>
                                showToast(failure(e)),
                            );
                    }}
                    onClose={() => backgroundFor.set(null)}
                />
            </If>
            <If when={active() && renaming()}>
                <Popup
                    label="Rename the dashboard"
                    onClose={() => renaming.set(false)}
                    width={360}
                    style={{ padding: S.lg, gap: S.md }}
                >
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        Rename the dashboard
                    </Text>
                    <Input
                        value={title()}
                        onChange={({ value }) => title.set(value)}
                        onSubmit={() => {
                            const b = board();
                            if (b && title().trim())
                                void saveDashboard(props.name, { ...b, title: title().trim() });
                            renaming.set(false);
                        }}
                        submitBehavior="submit"
                        style={{
                            fontSize: T.ui,
                            paddingHorizontal: S.sm,
                            paddingVertical: z(6),
                            borderWidth: 1,
                            borderColor: C().border,
                            borderRadius: R.sm,
                            color: C().fg,
                            backgroundColor: C().sunken,
                        }}
                    />
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                        <Button label="Cancel" onPress={() => renaming.set(false)} />
                        <Button
                            label="Rename"
                            tone="primary"
                            onPress={() => {
                                const b = board();
                                if (b && title().trim())
                                    void saveDashboard(props.name, { ...b, title: title().trim() });
                                renaming.set(false);
                            }}
                        />
                    </View>
                </Popup>
            </If>
        </View>
    );
}

/** The grid's scroll area, as tall as its tiles need. */
function ScrollGrid(props: { height: number; children: any }) {
    return (
        <Scroll style={{ flex: 1 }}>
            <View style={{ height: props.height, position: 'relative' }}>{props.children}</View>
        </Scroll>
    );
}

type Drag = { index: number; left: number; top: number; w?: number; h?: number };

/** How tiles move into place: quick, and without overshooting cells. */
const SLIDE: LayoutAnimationAnimation = { type: 'spring', springDamping: 0.9, duration: 220 };

interface Grid {
    stack: () => {
        positions: Map<string, { top: number; height: number }>;
        height: number;
        width: number;
    } | null;
    cell: () => number;
    leftOf: (x: number) => number;
    topOf: (y: number) => number;
    span: (n: number, unit: number) => number;
    tiles: () => Cell[];
    dragging: Signal<Drag | null>;
    preview: Signal<Cell[] | null>;
    save: (tiles: Cell[]) => void;
    ask: (text: string) => void;
}

/**
 * The grid, faintly, while a tile moves or resizes: every cell, and an outline where the tile will
 * land when it's let go.
 */
function Guides(props: { grid: Grid }) {
    const g = props.grid;
    const landing = () => {
        const index = g.dragging()?.index;
        return index === undefined ? undefined : g.preview()?.[index];
    };
    return (
        <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
            {/* Every cell, drawn at once: a view each made picking a tile up stall. */}
            <Canvas
                style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
                draw={(cx, size) => {
                    cx.clearRect(0, 0, size.width, size.height);
                    cx.fillStyle = C().hover;
                    const side = g.cell();
                    for (let y = 0; g.topOf(y) < size.height; y++)
                        for (let x = 0; x < COLUMNS; x++) {
                            cx.beginPath();
                            cx.roundRect(g.leftOf(x), g.topOf(y), side, side, R.sm);
                            cx.fill();
                        }
                }}
            />
            <If when={landing()}>
                <View
                    testID="landing"
                    style={{
                        position: 'absolute',
                        left: g.leftOf(landing()!.x),
                        top: g.topOf(landing()!.y),
                        width: g.span(landing()!.w, g.cell()),
                        height: g.span(landing()!.h, g.cell()),
                        borderRadius: R.md,
                        borderWidth: 2,
                        borderColor: SEDGE_EDGE,
                        backgroundColor: SEDGE_DIM,
                    }}
                />
            </If>
        </View>
    );
}

/**
 * One tile: its app's page, a header to drag it by, a corner to resize it. Its handlers are made
 * once; only where it is and how big follow the drag, so a drag isn't lost half way.
 */
function Tile(props: {
    active: () => boolean;
    tile: () => Cell;
    index: () => number;
    grid: Grid;
    place: string;
    menu: () => MenuItem[];
}) {
    const g = props.grid;
    const mine = () => g.dragging()?.index === props.index();
    const stacked = () => g.stack()?.positions.get(props.tile().app);
    const left = () => (g.stack() ? PAD : mine() ? g.dragging()!.left : g.leftOf(props.tile().x));
    const top = () => stacked()?.top ?? (mine() ? g.dragging()!.top : g.topOf(props.tile().y));
    const width = () =>
        g.stack()?.width ??
        (mine() && g.dragging()!.w !== undefined
            ? g.dragging()!.w!
            : g.span(props.tile().w, g.cell()));
    const height = () =>
        stacked()?.height ??
        (mine() && g.dragging()!.h !== undefined
            ? g.dragging()!.h!
            : g.span(props.tile().h, g.cell()));
    const app = () => appOf(props.tile().app);
    let box: ViewRef | undefined;
    // Made room for, or moved by a save: it slides to its new cell rather than jumping there.
    let was = '';
    effect(() => {
        const t = props.tile();
        const at = `${t.x},${t.y},${t.w},${t.h}`;
        if (was && at !== was && !untracked(mine)) box?.animateLayout(SLIDE);
        was = at;
    });
    let from = { left: 0, top: 0, w: 0, h: 0, base: [] as Cell[] };
    const done = () => {
        if (!mine()) return;
        // Let go: it settles from under the pointer into its cell.
        box?.animateLayout(SLIDE);
        const next = g.preview();
        g.dragging.set(null);
        g.preview.set(null);
        if (next) g.save(next);
    };
    const move = holding({
        grant: () => {
            if (g.stack()) return;
            from = { left: left(), top: top(), w: 0, h: 0, base: [...g.tiles()] };
            g.dragging.set({ index: props.index(), left: from.left, top: from.top });
        },
        move: (dx, dy) => {
            if (!mine()) return;
            const l = from.left + dx;
            const t = from.top + dy;
            g.dragging.set({ index: props.index(), left: l, top: t });
            g.preview.set(
                moveTile(
                    from.base,
                    props.index(),
                    Math.round((l - PAD) / (g.cell() + GAP)),
                    Math.round((t - PAD) / (g.cell() + GAP)),
                ),
            );
        },
        release: done,
    });
    const resize = holding({
        grant: () => {
            if (g.stack()) return;
            from = { left: left(), top: top(), w: width(), h: height(), base: [...g.tiles()] };
            g.dragging.set({
                index: props.index(),
                left: from.left,
                top: from.top,
                w: from.w,
                h: from.h,
            });
        },
        move: (dx, dy) => {
            if (!mine()) return;
            const w = Math.max(g.cell(), from.w + dx);
            const h = Math.max(g.cell(), from.h + dy);
            g.dragging.set({ index: props.index(), left: from.left, top: from.top, w, h });
            g.preview.set(
                resizeTile(
                    from.base,
                    props.index(),
                    Math.round((w + GAP) / (g.cell() + GAP)),
                    Math.round((h + GAP) / (g.cell() + GAP)),
                ),
            );
        },
        release: done,
    });
    return (
        <View
            ref={(r) => (box = r)}
            testID={`tile:${props.tile().app}`}
            style={{
                position: 'absolute',
                left: left(),
                top: top(),
                width: width(),
                height: height(),
                zIndex: mine() ? 2 : 1,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: mine() ? SEDGE_EDGE : C().border,
                backgroundColor: C().raised,
                overflow: 'hidden',
                boxShadow: mine() ? '0 12px 32px rgba(0,0,0,0.3)' : undefined,
            }}
        >
            <View
                testID={`tile-head:${props.tile().app}`}
                {...move.panHandlers}
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.xs,
                    height: z(30),
                    paddingLeft: S.md,
                    paddingRight: S.xs,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                    cursor: g.stack() ? 'default' : mine() ? 'grabbing' : 'grab',
                }}
            >
                <Text
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        fontWeight: '600',
                        color: C().fg,
                        numberOfLines: 1,
                    }}
                >
                    {app()?.entry.title ?? props.tile().app}
                </Text>
                <IconButton
                    name="output"
                    label="Open in a tab"
                    size={12}
                    onPress={() => openApp(props.tile().app)}
                />
                <IconButton
                    name="more"
                    label="Tile"
                    size={12}
                    onPress={() => void Menu.popup(props.menu())}
                />
            </View>
            <If when={app()} else={<Muted>{`${props.tile().app} is gone.`}</Muted>}>
                <AppView
                    name={props.tile().app}
                    view="tile"
                    active={props.active}
                    onOpen={() => openApp(props.tile().app)}
                    onFix={(error) =>
                        g.ask(
                            `The ${app()?.entry.title ?? props.tile().app} tile shows this error: ${error}\nFix it.`,
                        )
                    }
                />
            </If>
            <If when={!g.stack()}>
                <View
                    testID={`tile-corner:${props.tile().app}`}
                    {...resize.panHandlers}
                    style={{
                        position: 'absolute',
                        right: 0,
                        bottom: 0,
                        width: z(18),
                        height: z(18),
                        cursor: 'nwse-resize',
                        alignItems: 'flex-end',
                        justifyContent: 'flex-end',
                        padding: z(4),
                    }}
                >
                    <View
                        style={{
                            width: z(7),
                            height: z(7),
                            borderRightWidth: 2,
                            borderBottomWidth: 2,
                            borderColor: C().fg3,
                            borderBottomRightRadius: R.xs,
                        }}
                    />
                </View>
            </If>
        </View>
    );
}
