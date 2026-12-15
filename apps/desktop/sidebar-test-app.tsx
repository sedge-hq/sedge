// The sidebar alone, with two agents, three apps, a dashboard and two of today's chats, for test/ui/sidebar.test.tsx (an app entry
// beside App.tsx, so it ships the same files): their context menus, and renaming in place.
import { effect, mount, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { apps, dashboards } from './src/apps';
import { chats } from './src/chats';
import { ArchivedSheet, archivedOpen, Sidebar } from './src/sidebar';
import { setPin } from './src/pins';
import { setItemArchived } from './src/archive';
import { prefsLoaded } from './src/prefs';
import { agents, type AgentInfo } from './src/store';

apps.set([
    { name: 'todo', entry: { title: 'To do' }, records: 0, problems: [] },
    {
        name: 'inbox-traffic',
        entry: { title: 'Inbox traffic', sidebar: false },
        records: 0,
        problems: [],
    },
    { name: 'reading', entry: { title: 'Reading list' }, records: 0, problems: [] },
]);
agents.set([
    { name: 'main', purpose: 'You talk with it.' },
    { name: 'ci', purpose: 'Watch CI.' },
] as unknown as AgentInfo[]);
const chat = (title: string, at: number) => ({
    path: `/chats/${title}.jsonl`,
    title,
    full: title,
    at,
    parent: null,
    branches: [],
    project: null,
    place: null,
});
// Just these two, whatever the dev home has on disk (the chats load from it, and again on changes).
const mine = [
    chat('Plan the release', Date.now() - 60_000),
    chat('Fix the login page', Date.now() - 120_000),
];
effect(() => {
    if (chats() !== mine) chats.set(mine);
});
dashboards.set({ home: { title: 'Team board', tiles: [{ app: 'todo', x: 0, y: 0, w: 8, h: 6 }] } });
// What the tests reach in Pinned: a dashboard, an app, and both agents. Once the saved preferences
// are read, so pinning adds to them instead of writing over them.
void prefsLoaded.then(() => {
    // A run that stopped halfway may have left it archived.
    setItemArchived('apps', 'todo', 'To do', false);
    setPin('dashboards', 'home', true);
    setPin('apps', 'todo', true);
    setItemArchived('apps', 'inbox-traffic', 'Inbox traffic', false);
    setPin('apps', 'inbox-traffic', true);
    setPin('agents', 'main', true);
    setPin('agents', 'ci', true);
});

mount(() => (
    <Window id="main" title="Sidebar" width={320} height={800}>
        <View style={{ flex: 1 }}>
            <Sidebar onNewChat={() => undefined} onSettings={() => undefined} />
            <If when={archivedOpen()}>
                <ArchivedSheet />
            </If>
        </View>
    </Window>
));
