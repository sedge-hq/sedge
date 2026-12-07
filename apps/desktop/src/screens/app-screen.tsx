// An app in a tab of its own: its page (app-view.tsx), and Ask sedge beside it to change it ("add a
// due date to the cards"), fix it, or answer about it. The menu puts it on a dashboard, or removes it.
import { signal, Text, View } from 'nsh';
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
import { C, S, T } from '../theme';
import { chooseLook } from '../look-sheet';
import { Button, Header, IconButton, Muted, tip } from '../ui';
import { SidePanel } from '../side-panel';
import { AskPanel, draftIn } from './workflow-chat';
import { showToast } from '../chatmeta';

/** Ask sedge is open beside apps. */
export const asking = signal(false);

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
    const read = await daemon.call<{ entry: AppEntry; html: string }>('App', { name });
    await daemon.call('SaveApp', { name, entry: { ...read.entry, ...look }, html: read.html });
    await loadApps();
}

/** Gives an app a new title: its entry changes, its page and records stay. */
export async function renameApp(name: string, title: string) {
    const read = await daemon.call<{ entry: AppEntry; html: string }>('App', { name });
    await daemon.call('SaveApp', { name, entry: { ...read.entry, title }, html: read.html });
    await loadApps();
}

export function AppScreen(props: { name: string }) {
    const app = () => appOf(props.name);
    const place = `app:${props.name}`;

    return (
        <View style={{ flex: 1 }}>
            <Header
                back={{ label: 'All apps', onPress: () => screen.set('apps') }}
                title={app()?.entry.title ?? props.name}
                summary={app()?.entry.description}
                onSummary={(description) =>
                    void setAppLook(props.name, { description }).catch((e) => showToast(failure(e)))
                }
                glyph={emojiOf(app()?.entry.icon)}
                glyphColor={app()?.entry.color}
                icon="panel"
                onGlyph={() => chooseLook('app', props.name)}
                onRename={(title) =>
                    void renameApp(props.name, title).catch((e) => showToast(failure(e)))
                }
            >
                <View tooltip={tip('Reload the app')}>
                    <IconButton
                        name="retry"
                        label="Reload the app"
                        onPress={() => reloadApp(props.name)}
                    />
                </View>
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
                            {
                                label: 'Put on a dashboard',
                                onSelect: () => putAppOnDashboard(props.name),
                            },
                            { type: 'separator' },
                            { label: 'Remove app', onSelect: () => removeApp(props.name) },
                        ])
                    }
                />
            </Header>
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
                        onFix={(error) => {
                            draftIn(place, `The page shows this error: ${error}\nFix it.`);
                            asking.set(true);
                        }}
                    />
                    <If when={asking()}>
                        <SidePanel id="app" width={380}>
                            <AskPanel
                                place={place}
                                context={() => context(props.name)}
                                intro={{
                                    title: 'Change this app',
                                    text: "Say what to change, or ask about what's in it. Sedge asks before it saves.",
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
