// A screen with a side panel, for test/ui/side-panel.test.tsx (an app entry beside App.tsx, so it
// ships the same files): what's beside the panel, and the panel, resized by its left edge.
import { mount, Text, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { SidePanel } from './src/side-panel';

mount(() => (
    <Window id="main" title="Side panel" width={1200} height={800}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
            <View testID="content" style={{ flex: 1, minWidth: 0 }}>
                <Text>What the panel is beside</Text>
            </View>
            <SidePanel id="test" width={380}>
                <Text>Ask sedge</Text>
            </SidePanel>
        </View>
    </Window>
));
