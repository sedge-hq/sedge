// A dashboard alone, with two tiles, for test/ui/dashboard.test.tsx (an app entry beside App.tsx, so
// it ships the same files): moving a tile by its header and resizing it by its corner.
import { mount, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { apps, dashboards } from './src/apps';
import { ModelPicker } from './src/modelpicker';
import { DashboardScreen } from './src/screens/dashboard';

apps.set([
    { name: 'todo', entry: { title: 'To do' }, records: 0, problems: [] },
    { name: 'prs', entry: { title: 'Open PRs', sidebar: false }, records: 0, problems: [] },
]);
dashboards.set({
    home: {
        title: 'Home',
        tiles: [
            { app: 'todo', x: 0, y: 0, w: 24, h: 12 },
            { app: 'prs', x: 24, y: 0, w: 12, h: 6 },
        ],
    },
});

mount(() => (
    <Window id="main" title="Dashboard" width={1200} height={800}>
        <View style={{ flex: 1 }}>
            <DashboardScreen name="home" />
            <ModelPicker />
        </View>
    </Window>
));
