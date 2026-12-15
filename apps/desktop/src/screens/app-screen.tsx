// An app in a tab of its own: its page (app-view.tsx), and Ask sedge beside it to change it ("add a
// due date to the cards"), fix it, or answer about it. The menu puts it on a dashboard, or removes it.
import { effect, signal, Text, View } from 'nsh';
import { Menu } from 'nsh/desktop';
import { AppView, reloadApp } from '../app-view';
import {
    appOf,
    emojiOf,
    dashboards,
    loadApps,
    openApp,
    openDashboard,
    saveDashboard,
    type AppEntry,
} from '../apps';
import { addTile, DEFAULT_SIZE } from '../dashboard-grid';
import { chooseOption } from '../modelpicker';
import { screen } from '../shell';
import { daemon, failure } from '../store';
import { C, S, T, z } from '../theme';
import { chooseLook } from '../look-sheet';
import { Button, Header, IconButton, Muted, tip } from '../ui';
import { SidePanel } from '../side-panel';
import { appPanel, exportApp, HistoryPanel, SourcesPanel, Updated } from '../app-panels';
import { AskPanel, draftIn, pointedIn, pointIn } from './workflow-chat';
import { showToast } from '../chatmeta';
import {
    PreviewHeader,
    besidePointing,
    chatPointed,
    chatDraft,
    pointAtPreview,
    previewCheck,
} from './chat';

/** Ask sedge is open beside apps. */
export const asking = signal(false);

/** Pointing at a part of the app's page, to ask about it: the next click picks it. */
export const pointing = signal(false);

/** What sedge is told with each message from beside an app. */
const context = (name: string) => {
    const app = appOf(name);
    return app
        ? `[Context: the app "${app.entry.title}" (${name}) is open in its own tab, ${app.records} records. Its entry: ${JSON.stringify(app.entry)}. Answer what the user says. Change the app only when they ask for a change: then read its page and records with the app tool and follow the sedge-apps skill (save_app under the same name).]`
        : `[Context: the app ${name} is open, but sedge has no app by that name now.]`;
};

/** Puts an app on a dashboard you pick, or a new one, and opens it there. */
export const putAppOnDashboard = (name: string) =>
    chooseOption(
        `Put ${appOf(name)?.entry.title ?? name} on a dashboard`,
        [
            ...Object.entries(dashboards()).map(([name, board]) => ({
                value: name,
                label: board.title,
                detail: `${board.tiles.length} tile${board.tiles.length === 1 ? '' : 's'}`,
            })),
            {
                value: '\u0000new',
                label: 'New dashboard',
                detail: 'A dashboard with this app on it',
            },
        ],
        null,
        (pick) => {
            const size = appOf(name)?.entry.size ?? DEFAULT_SIZE;
            const target = pick === '\u0000new' ? freeName('dashboard') : pick;
            const board = dashboards()[target] ?? { title: 'Dashboard', tiles: [] };
            void saveDashboard(target, {
                ...board,
                tiles: addTile(board.tiles, name, size.w, size.h),
            })
                .then(() => openDashboard(target))
                .catch((e) => showToast(failure(e)));
        },
    );

/** Removes an app, after asking: its page and records go, and it comes off every dashboard. */
export const removeApp = (name: string) =>
    chooseOption(
        `Remove ${appOf(name)?.entry.title ?? name}?`,
        [
            {
                value: 'remove',
                label: 'Remove it',
                detail: 'Its page and records are deleted, and it comes off every dashboard.',
            },
            { value: 'keep', label: 'Keep it', detail: '' },
        ],
        null,
        (pick) => {
            if (pick !== 'remove') return;
            void daemon
                .call('RemoveApp', { name: name })
                .then(async () => {
                    await loadApps();
                    screen.set('overview');
                })
                .catch((e) => showToast(failure(e)));
        },
    );

/** Opens an app with Ask sedge beside it. */
export function askAboutApp(name: string) {
    openApp(name);
    asking.set(true);
}

/** Gives an app another emoji or tile colour: its entry changes, its page and records stay. */
export async function setAppLook(
    name: string,
    look: { icon?: string; color?: string; description?: string },
) {
    const read = await daemon.call<AppRead>('App', { name });
    await daemon.call('SaveApp', resaved(name, read, { ...read.entry, ...look }));
    await loadApps();
}

type AppRead = { entry: AppEntry; html: string; files?: Record<string, string> };

/** The app saved again with a new entry: an app of files keeps its files (it's built again). */
const resaved = (name: string, read: AppRead, entry: AppEntry) => ({
    name,
    entry,
    html: read.files ? '' : read.html,
    ...(read.files ? { files: read.files } : {}),
});

/** Gives an app a new title: its entry changes, its page and records stay. */
export async function renameApp(name: string, title: string) {
    const read = await daemon.call<AppRead>('App', { name });
    await daemon.call('SaveApp', resaved(name, read, { ...read.entry, title }));
    await loadApps();
}

/** Opens Sources or History beside the app, or closes it when it's the one open. */
const togglePanel = (panel: 'sources' | 'history') =>
    appPanel.set(appPanel() === panel ? null : panel);

export function AppScreen(props: { name: string; active: () => boolean; beside: () => boolean }) {
    const { active, beside } = props;
    const full = () => active() && !beside();
    const app = () => appOf(props.name);
    const place = `app:${props.name}`;
    // Leaving the app (or opening another) stops pointing at its page.
    const width = signal(0);
    const compact = () => width() < z(650);
    effect(() => {
        if (full()) return () => pointing.set(false);
    });

    return (
        <View style={{ flex: 1 }} onLayout={(e) => width.set(e.bounds.size.width)}>
            <If
                when={beside()}
                else={
                    <Header
                        back={{ label: 'All apps', onPress: () => screen.set('apps') }}
                        title={app()?.entry.title ?? props.name}
                        summary={app()?.entry.description}
                        onSummary={(description) =>
                            void setAppLook(props.name, { description }).catch((e) =>
                                showToast(failure(e)),
                            )
                        }
                        glyph={emojiOf(app()?.entry.icon)}
                        glyphColor={app()?.entry.color}
                        icon="panel"
                        onGlyph={() => chooseLook('app', props.name)}
                        onRename={(title) =>
                            void renameApp(props.name, title).catch((e) => showToast(failure(e)))
                        }
                    >
                        <If when={width() >= z(760)}>
                            <Updated name={props.name} />
                        </If>
                        <View tooltip={tip('Reload the app')}>
                            <IconButton
                                name="retry"
                                label="Reload the app"
                                onPress={() => reloadApp(props.name)}
                            />
                        </View>
                        <If when={!compact()}>
                            <View tooltip={tip('Sources: where its data comes from')}>
                                <IconButton
                                    name="database"
                                    label="Sources"
                                    onPress={() => togglePanel('sources')}
                                />
                            </View>
                            <View tooltip={tip('History: every version sedge saved')}>
                                <IconButton
                                    name="history"
                                    label="History"
                                    onPress={() => togglePanel('history')}
                                />
                            </View>
                        </If>
                        <View
                            tooltip={tip(
                                'Point at a part of the page to ask about it (Esc to stop)',
                            )}
                        >
                            <IconButton
                                name="pick"
                                label="Point at a part"
                                active={pointing()}
                                onPress={() => pointing.set(!pointing())}
                            />
                        </View>
                        <Button
                            label="Ask sedge"
                            icon="sparkle"
                            tone={asking() && !appPanel() ? 'primary' : 'plain'}
                            onPress={() => {
                                appPanel.set(null);
                                asking.set(!(asking() && !appPanel()));
                            }}
                        />
                        <Button
                            label="More"
                            icon="more"
                            onPress={() =>
                                void Menu.popup([
                                    ...(compact()
                                        ? [
                                              {
                                                  label: 'Sources',
                                                  onSelect: () => togglePanel('sources'),
                                              },
                                              {
                                                  label: 'History',
                                                  onSelect: () => togglePanel('history'),
                                              },
                                          ]
                                        : []),
                                    {
                                        label: 'Put on a dashboard',
                                        onSelect: () => putAppOnDashboard(props.name),
                                    },
                                    {
                                        label: 'Icon and colour',
                                        onSelect: () => chooseLook('app', props.name),
                                    },
                                    { type: 'separator' },
                                    {
                                        label: 'Export',
                                        submenu: [
                                            {
                                                label: 'Records as CSV',
                                                onSelect: () => void exportApp(props.name, 'csv'),
                                            },
                                            {
                                                label: 'Records as JSON',
                                                onSelect: () => void exportApp(props.name, 'json'),
                                            },
                                            {
                                                label: 'A copy of the page (HTML)',
                                                onSelect: () => void exportApp(props.name, 'page'),
                                            },
                                        ],
                                    },
                                    { type: 'separator' },
                                    { label: 'Remove app', onSelect: () => removeApp(props.name) },
                                ])
                            }
                        />
                    </Header>
                }
            >
                <PreviewHeader name={props.name} />
            </If>
            <If
                when={app()}
                else={
                    <View
                        style={{
                            flex: 1,
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: S.sm,
                        }}
                    >
                        <Text
                            style={{ fontSize: T.body, color: C().fg2 }}
                        >{`There's no app called ${props.name}.`}</Text>
                        <Muted>Ask sedge for one: "a board for my to-dos".</Muted>
                    </View>
                }
            >
                <View style={{ flex: 1, flexDirection: 'row' }}>
                    <AppView
                        name={props.name}
                        view="page"
                        active={active}
                        pointing={() => active() && (beside() ? besidePointing() : pointing())}
                        pointed={() =>
                            beside()
                                ? chatPointed()?.app === props.name
                                    ? chatPointed()!.parts.map((p) => p.id)
                                    : []
                                : pointedIn(place).map((p) => p.id)
                        }
                        onChecked={beside() ? previewCheck(props.name) : undefined}
                        onOpen={() => {
                            if (beside()) openApp(props.name);
                        }}
                        onPoint={(part, more) => {
                            if (beside()) return pointAtPreview(props.name, part, more);
                            // The part first: stopping says which parts keep their outline.
                            if (part) pointIn(place, part, more || pointedIn(place).length > 0);
                            if (!more) pointing.set(false);
                            if (!part) return;
                            appPanel.set(null);
                            asking.set(true);
                        }}
                        onFix={(error) => {
                            if (beside())
                                return chatDraft.set(
                                    `The app's page shows this error: ${error}\nFix it.`,
                                );
                            draftIn(place, `The page shows this error: ${error}\nFix it.`);
                            asking.set(true);
                        }}
                    />
                    <If when={full() && appPanel()}>
                        <SidePanel id="app-info" width={380}>
                            {appPanel() === 'sources' ? (
                                <SourcesPanel name={props.name} />
                            ) : (
                                <HistoryPanel name={props.name} />
                            )}
                        </SidePanel>
                    </If>
                    <If when={full() && asking() && !appPanel()}>
                        <SidePanel id="app" width={380}>
                            <AskPanel
                                place={place}
                                context={() => context(props.name)}
                                intro={{
                                    title: 'Change this app',
                                    text: 'Say what to change or ask about the data in this app.',
                                    // Any app's: a board, a synth or a practice room.
                                    examples: [
                                        'Make it denser',
                                        'Add keyboard shortcuts',
                                        'What does it keep in its records?',
                                    ],
                                }}
                                placeholder={`Ask sedge about ${app()?.entry.title ?? props.name}`}
                                onSettled={() => void loadApps()}
                            />
                        </SidePanel>
                    </If>
                </View>
            </If>
        </View>
    );
}

/** A name like `dashboard`, `dashboard-2`, … that no dashboard has. */
export const freeName = (base: string) => {
    if (!dashboards()[base]) return base;
    for (let n = 2; ; n++) if (!dashboards()[`${base}-${n}`]) return `${base}-${n}`;
};
