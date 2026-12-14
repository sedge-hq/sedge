// Every app and dashboard as a launcher: a big rounded tile in its colour with its emoji, its name
// under it, and nothing else until you point at it. Pinned ones first; the apps that only live on
// dashboards fold into one tile; things to start from at the end.
import { Scroll, Text, View, signal } from 'nsh';
import { Input } from 'nsh/base';
import { Menu, type MenuItem } from 'nsh/desktop';
import { APP_STARTERS, DASHBOARD_STARTERS } from '../../../../packages/core/src/starters';
import {
    appPage,
    apps,
    dashboardPage,
    dashboards,
    emojiOf,
    openApp,
    openDashboard,
    type AppInfo,
    type Dashboard,
} from '../apps';
import { Icon, type IconName } from '../glyphs';
import { isArchived } from '../archive';
import { isPinned } from '../pins';
import { screen } from '../shell';
import { appMenu, dashboardMenu, newAppMenu } from '../sidebar';
import { StarterGallery } from '../starter-gallery';
import { startChat } from './chat';
import { C, R, S, T, z } from '../theme';
import { Button, Header, tip } from '../ui';

/** A launcher tile: the icon, its name under it; what it is on hover; its menu on right-click. */
export function Tile(props: {
    label: string;
    detail?: string;
    icon?: string;
    glyph: IconName;
    color?: string;
    /** A small mark in the icon's corner: a dashboard's gauge. */
    badge?: IconName;
    pinned?: boolean;
    selected?: boolean;
    /** A starter: an outline to fill in, not a thing that's there. */
    dashed?: boolean;
    /** A quiet line under the name: a workflow's last run, say. */
    sub?: string;
    /** Drawn when there's no emoji: a letter, as an avatar (an agent before it has an icon). */
    letter?: string;
    /** The sub line's colour, when it needs one (questions waiting, a problem). */
    subColor?: string;
    /** A folder of more tiles: up to four emoji in a little grid. */
    folder?: string[];
    onPress: () => void;
    menu?: () => MenuItem[];
}) {
    return (
        <View
            role="button"
            accessibilityLabel={props.label}
            tooltip={props.detail ? tip(props.detail) : undefined}
            onPress={props.onPress}
            onContextMenu={
                props.menu ? (e) => void Menu.popup(props.menu!(), e.pagePosition) : undefined
            }
            hoverStyle={{ backgroundColor: C().hover }}
            style={{
                width: z(112),
                alignItems: 'center',
                gap: S.sm,
                paddingTop: S.md,
                paddingBottom: S.sm,
                paddingHorizontal: S.xs,
                borderRadius: R.md,
                backgroundColor: props.selected ? C().selected : 'transparent',
            }}
        >
            <View
                style={{
                    width: z(72),
                    height: z(72),
                    borderRadius: R.lg,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: props.dashed ? 'transparent' : (props.color ?? C().raised),
                    borderWidth: props.dashed || !props.color ? 1.5 : 0,
                    borderStyle: props.dashed ? 'dashed' : 'solid',
                    borderColor: C().border,
                    boxShadow: props.dashed ? undefined : '0 6px 16px rgba(0,0,0,0.22)',
                }}
            >
                <If
                    when={props.folder}
                    else={
                        <If
                            when={props.icon}
                            else={
                                <If
                                    when={props.letter}
                                    else={<Icon name={props.glyph} size={26} color={C().fg2} />}
                                >
                                    <Text
                                        style={{
                                            fontSize: z(32),
                                            lineHeight: z(72),
                                            fontWeight: '700',
                                            color: '#ffffff',
                                        }}
                                    >
                                        {props.letter!}
                                    </Text>
                                </If>
                            }
                        >
                            <Text
                                style={{
                                    fontSize: z(34),
                                    lineHeight: z(72),
                                    textAlign: 'center',
                                }}
                            >
                                {props.icon!}
                            </Text>
                        </If>
                    }
                >
                    <View
                        style={{
                            width: z(48),
                            height: z(48),
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            alignContent: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <Each of={(props.folder ?? []).slice(0, 4)}>
                            {(e) => (
                                <View
                                    style={{
                                        width: z(24),
                                        height: z(24),
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <Text style={{ fontSize: z(15) }}>{e()}</Text>
                                </View>
                            )}
                        </Each>
                    </View>
                </If>
                <If when={props.badge}>
                    <View
                        style={{
                            position: 'absolute',
                            right: -z(4),
                            bottom: -z(4),
                            width: z(22),
                            height: z(22),
                            borderRadius: R.round(z(22)),
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: C().bg,
                            borderWidth: 1,
                            borderColor: C().border,
                        }}
                    >
                        <Icon name={props.badge!} size={12} color={C().fg2} />
                    </View>
                </If>
                <If when={props.pinned}>
                    <View style={{ position: 'absolute', top: -z(5), right: -z(5) }}>
                        <Icon name="pinned" size={13} color={C().fg2} />
                    </View>
                </If>
            </View>
            <Text
                style={{
                    fontSize: T.meta,
                    lineHeight: z(16),
                    color: props.dashed ? C().fg2 : C().fg,
                    textAlign: 'center',
                    numberOfLines: 2,
                }}
            >
                {props.label}
            </Text>
            <If when={props.sub}>
                <Text
                    style={{
                        fontSize: T.meta,
                        lineHeight: z(14),
                        marginTop: -z(6),
                        color: props.subColor ?? C().fg3,
                        textAlign: 'center',
                        numberOfLines: 1,
                    }}
                >
                    {props.sub!}
                </Text>
            </If>
        </View>
    );
}

function Row(props: { title: string; children: any }) {
    return (
        <View style={{ gap: S.xs }}>
            <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg3, marginLeft: S.sm }}>
                {props.title}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.xs }}>
                {props.children}
            </View>
        </View>
    );
}

/** One item: an app or a dashboard, as the page draws it. */
type Item =
    | { kind: 'app'; name: string; app: AppInfo }
    | { kind: 'dashboard'; name: string; board: Dashboard };

const pinnedOf = (i: Item) => isPinned(i.kind === 'app' ? 'apps' : 'dashboards', i.name);

function ItemTile(props: { item: () => Item }) {
    const i = props.item;
    const app = () => {
        const it = i();
        return it.kind === 'app' ? it.app : null;
    };
    const board = () => {
        const it = i();
        return it.kind === 'dashboard' ? it.board : null;
    };
    return (
        <Tile
            label={app()?.entry.title ?? board()?.title ?? i().name}
            detail={
                app()?.entry.description ??
                (board() ? `A dashboard of ${board()!.tiles.length} tiles` : undefined)
            }
            icon={emojiOf(app()?.entry.icon ?? board()?.icon)}
            glyph={app() ? 'panel' : 'gauge'}
            color={app()?.entry.color ?? board()?.color}
            badge={board() ? 'gauge' : undefined}
            pinned={pinnedOf(i())}
            selected={screen() === (app() ? appPage(i().name) : dashboardPage(i().name))}
            onPress={() => (app() ? openApp(i().name) : openDashboard(i().name))}
            menu={() => (app() ? appMenu(i().name) : dashboardMenu(i().name))}
        />
    );
}

export function AppsPage() {
    const query = signal('');
    /** The apps that only live on dashboards, folded into one tile until opened. */
    const tilesOpen = signal(false);
    const searching = () => !!query().trim();
    const fits = (...words: Array<string | undefined>) =>
        !searching() || words.some((w) => w?.toLowerCase().includes(query().trim().toLowerCase()));
    const items = (): Item[] => [
        ...Object.entries(dashboards())
            .filter(([name, board]) => fits(board.title, name) && !isArchived('dashboards', name))
            .map(([name, board]) => ({ kind: 'dashboard' as const, name, board })),
        ...apps()
            .filter(
                (a) =>
                    fits(a.entry.title, a.entry.description, a.name) && !isArchived('apps', a.name),
            )
            .map((app) => ({ kind: 'app' as const, name: app.name, app })),
    ];
    const pinned = () => items().filter(pinnedOf);
    const boards = () => items().filter((i) => i.kind === 'dashboard' && !pinnedOf(i));
    const own = () =>
        items().filter((i) => i.kind === 'app' && i.app.entry.sidebar !== false && !pinnedOf(i));
    const tiles = () =>
        items().filter((i) => i.kind === 'app' && i.app.entry.sidebar === false && !pinnedOf(i));
    /** The apps on dashboards, under the dashboard each is on (the first, if several), then the rest. */
    const tileGroups = () => {
        const left = new Map(tiles().map((i) => [i.name, i]));
        const groups: Array<{ title: string; items: Item[] }> = [];
        for (const [, board] of Object.entries(dashboards())) {
            const items = board.tiles.flatMap((t) => {
                const it = left.get(t.app);
                if (!it) return [];
                left.delete(t.app);
                return [it];
            });
            if (items.length) groups.push({ title: `On ${board.title}`, items });
        }
        if (left.size) groups.push({ title: 'On no dashboard now', items: [...left.values()] });
        return groups;
    };
    const folder = () =>
        tiles()
            .slice(0, 4)
            .map((i) => (i.kind === 'app' ? emojiOf(i.app.entry.icon) : undefined) ?? '▫️');
    const key = (i: Item) => `${i.kind}:${i.name}`;
    const field = {
        fontSize: T.ui,
        paddingHorizontal: S.sm + 2,
        height: z(32),
        width: z(240),
        flexShrink: 1,
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        backgroundColor: C().sunken,
        color: C().fg,
        placeholderColor: C().fg3,
    } as const;
    return (
        <View style={{ flex: 1 }}>
            <Header title="Apps" summary="Open your apps and dashboards or make something new.">
                <Input
                    value={query()}
                    onChange={({ value }) => query.set(value)}
                    placeholder="Search apps and ideas"
                    style={field}
                />
                <Button label="New" icon="plus" menu tone="primary" onPress={newAppMenu} />
            </Header>
            <Scroll style={{ flex: 1 }}>
                <View
                    style={{
                        padding: S.xl,
                        gap: S.lg,
                        width: '100%',
                        maxWidth: z(1180),
                        alignSelf: 'center',
                    }}
                >
                    <If when={pinned().length}>
                        <Row title="Pinned">
                            <Each of={pinned()} key={key}>
                                {(i) => <ItemTile item={i} />}
                            </Each>
                        </Row>
                    </If>
                    <If when={boards().length}>
                        <Row title="Dashboards">
                            <Each of={boards()} key={key}>
                                {(i) => <ItemTile item={i} />}
                            </Each>
                        </Row>
                    </If>
                    <If when={own().length || (tiles().length && !searching())}>
                        <Row title="Apps">
                            <Each of={own()} key={key}>
                                {(i) => <ItemTile item={i} />}
                            </Each>
                            <If when={tiles().length && !searching()}>
                                <Tile
                                    label={`On dashboards · ${tiles().length}`}
                                    detail="Apps that live on dashboards as tiles. Each is an app of its own too: open it alone, or put it on another dashboard."
                                    glyph="grid"
                                    badge={tilesOpen() ? 'chevronDown' : 'chevronRight'}
                                    folder={folder()}
                                    selected={tilesOpen()}
                                    onPress={() => tilesOpen.set(!tilesOpen())}
                                />
                            </If>
                        </Row>
                    </If>
                    <If when={tiles().length && (tilesOpen() || searching())}>
                        <Each
                            of={tileGroups()}
                            key={(g: { title: string; items: Item[] }) => g.title}
                        >
                            {(g) => (
                                <Row title={g().title}>
                                    <Each of={g().items} key={key}>
                                        {(i) => <ItemTile item={i} />}
                                    </Each>
                                </Row>
                            )}
                        </Each>
                    </If>
                    <If when={!searching()}>
                        <View style={{ gap: S.xs, marginTop: items().length ? S.lg : 0 }}>
                            <Text style={{ fontSize: z(21), fontWeight: '600', color: C().fg }}>
                                What would you like to make?
                            </Text>
                            <Text style={{ fontSize: T.body, color: C().fg2 }}>
                                Pick an example to draft a request. Edit it before sending to make
                                it your own.
                            </Text>
                        </View>
                    </If>
                    <StarterGallery
                        title="Apps"
                        starters={APP_STARTERS}
                        query={query()}
                        choose={(s) => startChat(s.prompt)}
                        preview
                    />
                    <StarterGallery
                        title="Dashboards"
                        starters={DASHBOARD_STARTERS}
                        query={query()}
                        choose={(s) => startChat(s.prompt)}
                        limit={6}
                    />
                    <If
                        when={
                            searching() &&
                            !items().length &&
                            ![...APP_STARTERS, ...DASHBOARD_STARTERS].some((s) =>
                                fits(s.title, s.detail, 'Apps', 'Dashboards'),
                            )
                        }
                    >
                        <Text style={{ fontSize: T.body, color: C().fg2 }}>
                            No apps or ideas match your search.
                        </Text>
                        <View style={{ alignSelf: 'flex-start' }}>
                            <Button
                                label="Draft a request"
                                icon="chat"
                                onPress={() =>
                                    startChat(`Help me make an app for ${query().trim()}.`)
                                }
                            />
                        </View>
                    </If>
                </View>
            </Scroll>
        </View>
    );
}
