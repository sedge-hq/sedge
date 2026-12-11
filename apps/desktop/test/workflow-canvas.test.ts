import { describe, expect, it } from 'vitest';
import {
    outlineOf,
    signalAsWorkflow,
    type Workflow,
} from '../../../packages/core/src/workflow-graph';
import {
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
