import { describe, expect, it } from 'vitest';
import {
    outlineOf,
    signalAsWorkflow,
    type Workflow,
} from '../../../packages/core/src/workflow-graph';
import {
    boxOf,
    cardSummary,
    revealStep,
    fittedView,
    nodeHeight,
    wireCurve,
    freshNode,
    inPort,
    newId,
    NODE_W,
    nodeAt,
    outPort,
    placesOf,
    sourceAt,
    withNode,
    withoutNode,
    withWire,
} from '../src/workflow-canvas';

const flow: Workflow = {
    nodes: {
        start: { type: 'start', signal: 'ci' },
        how: { type: 'decide', question: 'How bad?', answers: ['urgent', 'routine'] },
        page: { type: 'notify', text: 'Urgent: {{event.text}}' },
        note: { type: 'remember', name: 'last', value: '{{event.text}}' },
    },
    edges: [
        { from: 'start', to: 'how' },
        { from: 'how', out: 'urgent', to: 'page' },
        { from: 'how', out: 'routine', to: 'note' },
    ],
};

describe('the workflow canvas', () => {
    it('lays nodes without a place out in columns by their distance from the start', () => {
        const places = placesOf(flow);
        expect(places.start!.x).toBeLessThan(places.how!.x);
        expect(places.how!.x).toBeLessThan(places.page!.x);
        expect(places.page!.x).toBe(places.note!.x);
        expect(places.page!.y).not.toBe(places.note!.y);
        // A node you moved stays where you put it.
        const moved = withNode(flow, 'page', { ...flow.nodes.page!, x: 900, y: 10 });
        expect(placesOf(moved).page).toEqual({ x: 900, y: 10 });
    });

    it('centers the whole workflow above the zoom controls, even with a tall decision and negative positions', () => {
        const size = (n: number) => n * 1.5;
        const w = withNode(flow, 'how', {
            type: 'decide',
            question: 'When?',
            answers: ['today', 'tomorrow', 'this week', 'next week', 'later', 'never'],
            x: -420,
            y: 400,
        });
        const viewport = { width: 750, height: 520 };
        const placed = placesOf(w, size);
        const boxes = Object.entries(w.nodes).map(([key, node]) => boxOf(node, placed[key]!, size));
        const { scale, pan } = fittedView(w, viewport, size);
        const left = Math.min(...boxes.map((b) => (b.x + pan.x) * scale));
        const right = Math.max(...boxes.map((b) => (b.x + b.w + pan.x) * scale));
        const top = Math.min(...boxes.map((b) => (b.y + pan.y) * scale));
        const bottom = Math.max(...boxes.map((b) => (b.y + b.h + pan.y) * scale));
        expect(left).toBeCloseTo(viewport.width - right);
        expect(top).toBeCloseTo(viewport.height - size(40) - bottom);
        expect(Math.min(top, left)).toBeCloseTo(30);
        expect(scale).toBeLessThan(1);
        expect(placed.how).toEqual({ x: -420, y: 400 });
    });

    it('leaves space for all answers and balances the branches when tidying', () => {
        const w = withNode(flow, 'page', {
            type: 'decide',
            question: 'Who?',
            answers: ['Alex', 'Charlie', 'Dee', 'Jules', 'Leo', 'Sam', 'Taylor'],
        });
        const places = placesOf(w);
        expect(places.page!.y + nodeHeight(w.nodes.page!)).toBeLessThan(places.note!.y);
        const middle = places.start!.y + nodeHeight(w.nodes.start!) / 2;
        expect(middle).toBeCloseTo(
            (places.page!.y + places.note!.y + nodeHeight(w.nodes.note!)) / 2,
        );
        const moved = withNode(w, 'page', { ...w.nodes.page!, x: 5, y: 70 });
        expect(placesOf(moved).note).toEqual(places.note);
    });

    it('keeps a short wire between the cards and its enlarged port usable', () => {
        const size = (n: number) => n * 1.6;
        const places = placesOf(flow, size);
        const start = outPort(flow.nodes.how!, places.how!, 'unsure', size);
        const end = inPort({ x: start.x + 30, y: start.y - 100 }, size);
        const { c1, c2 } = wireCurve(start, end);
        expect(c1.x).toBeLessThanOrEqual(c2.x);
        expect(c1.x).toBeGreaterThan(start.x);
        expect(c2.x).toBeLessThan(end.x);
        expect(sourceAt(flow, places, start, 'page', size)).toEqual({ id: 'how', out: 'unsure' });
        expect(nodeAt(flow, places, { x: start.x - 20, y: start.y }, size)).toBe('how');
    });

    it('pans only as far as needed for the new step when a wire ends near the inspector', () => {
        const view = { width: 880, height: 560 };
        const box = boxOf(flow.nodes.page!, { x: 1040, y: 620 });
        const pan = revealStep(box, view, { x: 30, y: 20 }, 0.75);
        expect((box.x + box.w + pan.x) * 0.75).toBeCloseTo(864);
        expect((box.y + box.h + pan.y) * 0.75).toBeCloseTo(504);
        expect(revealStep({ ...box, x: 520, y: 325 }, view, pan, 0.75)).toEqual(pan);
    });

    it('shows readable signal and app names without exposing raw record templates on the card', () => {
        const title = (id: string) => (id === 'notes' ? 'My notes' : undefined);
        expect(cardSummary({ type: 'start', signal: 'alerts', every: '2h' }, title)).toBe(
            'Events from alerts and every 2h',
        );
        expect(
            cardSummary(
                { type: 'app', app: 'notes', action: 'add', record: '{"title":"{{event.text}}"}' },
                title,
            ),
        ).toBe('Add to My notes');
        expect(
            cardSummary({ type: 'app', app: 'queue', action: 'wait', record: '{}' }, title),
        ).toContain('queue and wait');
    });

    it('finds the node under the pointer, so a wire dropped on it connects', () => {
        const places = placesOf(flow);
        const page = places.page!;
        expect(nodeAt(flow, places, { x: page.x + 10, y: page.y + 10 })).toBe('page');
        expect(nodeAt(flow, places, { x: page.x + NODE_W + 50, y: page.y })).toBeUndefined();
    });

    it("puts each output's port on its own row, and the input on the left", () => {
        const at = { x: 100, y: 200 };
        const urgent = outPort(flow.nodes.how!, at, 'urgent');
        const routine = outPort(flow.nodes.how!, at, 'routine');
        expect(urgent.x).toBe(100 + NODE_W);
        expect(routine.y).toBeGreaterThan(urgent.y);
        expect(inPort(at).x).toBe(100);
    });

    it('wires once, never into a start or a node itself', () => {
        const once = withWire(flow, 'page', 'next', 'note');
        expect(once.edges).toContainEqual({ from: 'page', to: 'note' });
        expect(withWire(once, 'page', 'next', 'note').edges.length).toBe(once.edges.length);
        expect(withWire(flow, 'how', 'urgent', 'start')).toBe(flow);
        expect(withWire(flow, 'page', 'next', 'page')).toBe(flow);
    });

    it("drops a removed node's wires, and a removed answer's", () => {
        expect(withoutNode(flow, 'how').edges).toEqual([]);
        const fewer = withNode(flow, 'how', {
            type: 'decide',
            question: 'How bad?',
            answers: ['urgent', 'later'],
        });
        expect(fewer.edges).toEqual([
            { from: 'start', to: 'how' },
            { from: 'how', out: 'urgent', to: 'page' },
        ]);
    });

    it('names new nodes so none clash, and starts them ready to save', () => {
        expect(newId(flow, 'filter')).toBe('filter');
        expect(newId(flow, 'start')).toBe('start-2');
        expect(freshNode('decide', { x: 10.4, y: 20.6 })).toMatchObject({
            x: 10,
            y: 21,
            answers: ['urgent', 'routine'],
        });
    });
});

describe('a signal as a workflow', () => {
    it('makes its labels a decision, wired to its agent for the labels that wake it', () => {
        const w = signalAsWorkflow('mail', {
            instruction: 'Sort my mail.',
            labels: ['person', 'newsletter'],
            wakeOn: ['person'],
        });
        expect(outlineOf(w)).toBe(
            [
                "mail's events: Start: mail's events [start]",
                '  Labels: Decide: Which of these fits the event best? (person / newsletter / unsure) [label]',
                '    person → Agent sedge: Sort my mail. [agent]',
            ].join('\n'),
        );
    });

    it('goes straight to its agent when nothing decides first', () => {
        const w = signalAsWorkflow('ci', { instruction: 'Fix it.', agent: 'builds' });
        expect(w.edges).toEqual([{ from: 'start', to: 'agent' }]);
        expect(w.nodes.agent).toMatchObject({
            type: 'agent',
            agent: 'builds',
            instruction: 'Fix it.',
        });
    });
});

describe('.sflow files', () => {
    it('round-trip a workflow, and refuse what isn’t one', async () => {
        const { fromSflow, toSflow } = await import('../../../packages/core/src/workflow-graph');
        const text = toSflow('crash-alerts', { ...flow, from: '@acme/flows' }, 'sedge 0.19.0');
        expect(fromSflow(text)).toEqual({ name: 'crash-alerts', workflow: flow });
        expect(fromSflow('{ nope')).toEqual({ problem: "It isn't a .sflow file: it isn't JSON." });
        expect(fromSflow('{"name": "x"}')).toEqual({ problem: "It isn't a .sflow file." });
        expect(fromSflow('{"sflow": 99, "workflow": {}}')).toEqual({
            problem: 'It was made by a newer sedge: update sedge to open it.',
        });
        expect(
            fromSflow('{"sflow": 1, "name": "Bad Name!", "workflow": {"nodes": {}, "edges": []}}'),
        ).toEqual({
            name: 'imported',
            workflow: { nodes: {}, edges: [] },
        });
    });
});

describe('values a step can use', () => {
    it('offers the event, the step before, every step that can come before, and named values', async () => {
        const { valuesFor, upstreamOf } = await import('../../../packages/core/src/workflow-graph');
        const w: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                list: { type: 'tool', server: 'shop', tool: 'list' },
                how: { type: 'decide', question: 'Many?', answers: ['yes', 'no'] },
                tell: { type: 'notify', text: '' },
                other: { type: 'notify', text: '' },
            },
            edges: [
                { from: 'start', to: 'list' },
                { from: 'list', to: 'how' },
                { from: 'how', out: 'yes', to: 'tell' },
                // A loop back doesn't make a step its own input.
                { from: 'tell', to: 'how' },
            ],
        };
        expect([...upstreamOf(w, 'tell')].sort()).toEqual(
            ['how', 'list', 'start', 'tell'].filter((s) => s !== 'tell').sort(),
        );
        expect(valuesFor(w, 'tell', ['mode']).map((v) => v.value)).toEqual([
            '{{event.text}}',
            '{{event.details.}}',
            '{{last}}',
            '{{how}}',
            '{{list}}',
            '{{state.mode}}',
        ]);
        // A step nothing leads to has only the event and named values.
        expect(valuesFor(w, 'other').map((v) => v.value)).toEqual([
            '{{event.text}}',
            '{{event.details.}}',
        ]);
    });

    describe('a wire drawn back from an input', () => {
        // The loop in the question: the agent looks, a filter keeps failures, repeat goes again.
        const loop: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                agent: { type: 'agent', prompt: 'Look into it: {{event.text}}' },
                again: { type: 'repeat', times: 3 },
            },
            edges: [
                { from: 'start', to: 'agent' },
                { from: 'agent', to: 'again' },
            ],
        };
        const places = placesOf(loop);

        it("dropped on repeat's again dot, wires again back into the earlier step", () => {
            const at = outPort(loop.nodes.again!, places.again!, 'again');
            const source = sourceAt(loop, places, { x: at.x + 3, y: at.y - 2 }, 'agent');
            expect(source).toEqual({ id: 'again', out: 'again' });
            expect(withWire(loop, source!.id, source!.out, 'agent').edges).toContainEqual({
                from: 'again',
                out: 'again',
                to: 'agent',
            });
        });

        it('dropped on a step, takes its first output with no wire yet', () => {
            const inside = { x: places.agent!.x + 20, y: places.agent!.y + 20 };
            // agent's next goes to repeat already: failed is free.
            expect(sourceAt(loop, places, inside, 'again')).toEqual({ id: 'agent', out: 'failed' });
        });

        it('dropped on nothing, or on the same step, wires nothing', () => {
            expect(sourceAt(loop, places, { x: -500, y: -500 }, 'agent')).toBeUndefined();
            const own = { x: places.agent!.x + 20, y: places.agent!.y + 20 };
            expect(sourceAt(loop, places, own, 'agent')).toBeUndefined();
        });
    });
});
