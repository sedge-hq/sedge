// The workflow canvas alone, with a sample workflow open, for test/canvas.test.tsx (an app entry
// beside App.tsx, so it ships the same files): dragging steps,
// drawing wires and dropping them, with the mouse as the user does.
import { mount, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { openWorkflow, WorkflowEditor } from './src/screens/workflows';
import { ModelPicker } from './src/modelpicker';

openWorkflow('sample', {
    nodes: {
        start: { type: 'start', every: '1h', x: 40, y: 40 },
        ask: { type: 'agent', instruction: 'Any new comments? {{event.text}}', x: 340, y: 40 },
        how: { type: 'decide', question: 'Worth a reply?', answers: ['yes', 'no'], x: 340, y: 300 },
    },
    edges: [{ from: 'start', to: 'ask' }],
});

mount(() => (
    <Window id="main" title="Canvas" width={1200} height={800}>
        <View style={{ flex: 1 }}>
            <WorkflowEditor />
            <ModelPicker />
        </View>
    </Window>
));
