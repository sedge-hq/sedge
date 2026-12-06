// The sidebar alone, with two agents, two apps and a dashboard, for test/ui/sidebar.test.tsx (an app entry
// beside App.tsx, so it ships the same files): their context menus, and renaming in place.
import { mount, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { apps, dashboards } from './src/apps';
import { Sidebar } from './src/sidebar';
import { agents, type AgentInfo } from './src/store';

apps.set([
    { name: 'todo', entry: { title: 'To do' }, records: 0, problems: [] },
    { name: 'reading', entry: { title: 'Reading list' }, records: 0, problems: [] },
]);
agents.set([
    { name: 'main', purpose: 'You talk with it.' },
    { name: 'ci', purpose: 'Watch CI.' },
] as unknown as AgentInfo[]);
dashboards.set({ home: { title: 'Home', tiles: [{ app: 'todo', x: 0, y: 0, w: 8, h: 6 }] } });

mount(() => (
    <Window id="main" title="Sidebar" width={320} height={800}>
        <View style={{ flex: 1 }}>
            <Sidebar onNewChat={() => undefined} onSettings={() => undefined} />
        </View>
    </Window>
));
