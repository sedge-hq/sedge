// The workflow canvas's geometry, as plain functions (test/workflow-canvas.test.ts): where each
// node and its ports sit, which node a point is over, a place for nodes that have none, and what
// a new node of each kind starts as. The canvas itself is screens/workflows.tsx.
import {
    summaryOf,
    nextOf,
    outputsOf,
    type NodeType,
    type Workflow,
    type WorkflowNode,
} from '../../../packages/core/src/workflow-graph';

export const MIN_ZOOM = 0.3;
export const ZOOM_BAR = 40;
/** A node's width, its header's height, and the room each output takes, in points. */
export const NODE_W = 232;
export const HEAD_H = 34;
export const SUMMARY_H = 34;
export const PORT_H = 22;
export const NODE_PAD = 8;
type Measure = (points: number) => number;
const identity: Measure = (points) => points;

export interface Point {
    readonly x: number;
    readonly y: number;
}
export interface Rect extends Point {
    readonly w: number;
    readonly h: number;
}

/** Ports already list every answer. Leave room on the card for the question, and
 * keep full templates and identifiers available in the tooltip and step editor. */
export const cardSummary = (node: WorkflowNode, appTitle: (id: string) => string | undefined) => {
    if (node.type === 'start' && node.signal)
        return `Events from ${node.signal}${node.every ? ` and every ${node.every}` : ''}`;
    if (node.type === 'decide')
        return node.model ? `${node.question} · ${node.model}` : node.question;
    if (node.type === 'app') {
        const name = appTitle(node.app) || node.app;
        return node.action === 'wait' ? `Add to ${name} and wait for completion` : `Add to ${name}`;
    }
    return summaryOf(node);
};

/** How tall a node is: its header, its line of what it does, and a row per output. */
export const nodeHeight = (node: WorkflowNode, size: Measure = identity) =>
    size(HEAD_H) + size(SUMMARY_H) + outputsOf(node).length * size(PORT_H) + size(NODE_PAD);

/** Where each node sits: its own place, or one worked out from where it is in the graph. */
export const placesOf = (workflow: Workflow, size: Measure = identity): Record<string, Point> => {
    const places: Record<string, Point> = {};
    const ids = Object.keys(workflow.nodes);
    if (
        ids.every(
            (id) => workflow.nodes[id]!.x !== undefined && workflow.nodes[id]!.y !== undefined,
        )
    ) {
        for (const id of ids) places[id] = { x: workflow.nodes[id]!.x!, y: workflow.nodes[id]!.y! };
        return places;
    }
    // Columns by how many steps from a start; nodes no start reaches go last.
    const column: Record<string, number> = {};
    const queue = ids.filter((id) => workflow.nodes[id]!.type === 'start');
    for (const id of queue) column[id] = 0;
    while (queue.length) {
        const id = queue.shift()!;
        for (const out of outputsOf(workflow.nodes[id]!))
            for (const to of nextOf(workflow, id, out))
                if (column[to] === undefined) {
                    column[to] = column[id]! + 1;
                    queue.push(to);
                }
    }
    const deepest = Math.max(0, ...Object.values(column));
    // Stack each column by the space its steps actually take. Keep a moved step’s slot
    // so dragging one card doesn't shuffle its neighbours out from under the pointer.
    const heights: Record<number, number> = {};
    const gap = 54;
    for (const id of ids) {
        const col = column[id] ?? deepest + 1;
        const y = heights[col] === undefined ? 0 : heights[col]! + gap;
        places[id] = { x: 40 + col * (NODE_W + 80), y };
        heights[col] = y + nodeHeight(workflow.nodes[id]!, size);
    }
    const tallest = Math.max(0, ...Object.values(heights));
    for (const id of ids) {
        const node = workflow.nodes[id]!;
        const slot = places[id]!;
        const height = heights[column[id] ?? deepest + 1]!;
        places[id] =
            node.x !== undefined && node.y !== undefined
                ? { x: node.x, y: node.y }
                : { x: slot.x, y: 40 + (tallest - height) / 2 + slot.y };
    }
    return places;
};

/** A node's box on the canvas. */
export const boxOf = (node: WorkflowNode, at: Point, size: Measure = identity): Rect => ({
    x: at.x,
    y: at.y,
    w: NODE_W,
    h: nodeHeight(node, size),
});

/** Center the measured graph without changing saved positions. Pan is in unscaled canvas
 * coordinates. The zoom buttons sit over the bottom of the viewport. */
export const fittedView = (
    workflow: Workflow,
    view: { width: number; height: number },
    size: Measure = identity,
) => {
    const places = placesOf(workflow, size);
    const ids = Object.keys(places);
    if (!ids.length || view.width <= 0 || view.height <= 0)
        return { scale: 1, pan: { x: 0, y: 0 } };
    const boxes = ids.map((id) => boxOf(workflow.nodes[id]!, places[id]!, size));
    const left = Math.min(...boxes.map((box) => box.x));
    const right = Math.max(...boxes.map((box) => box.x + box.w));
    const top = Math.min(...boxes.map((box) => box.y));
    const bottom = Math.max(...boxes.map((box) => box.y + box.h));
    const height = Math.max(1, view.height - size(ZOOM_BAR));
    const scale = Math.max(
        MIN_ZOOM,
        Math.min(1, (view.width - 60) / (right - left), (height - 60) / (bottom - top)),
    );
    return {
        scale,
        pan: {
            x: (view.width / scale - right - left) / 2,
            y: (height / scale - bottom - top) / 2,
        },
    };
};

/** Bring a newly added step into view, keeping the drop position and zoom. If the
 * step is too large for the window, prioritize its header and input. */
export const revealStep = (
    box: Rect,
    view: { width: number; height: number },
    pan: Point,
    scale: number,
    size: Measure = identity,
): Point => {
    const pad = 16 / scale;
    const bringIntoView = (near: number, length: number, offset: number, available: number) =>
        Math.max(pad - near, Math.min(offset, available / scale - pad - near - length));
    return {
        x: bringIntoView(box.x, box.w, pan.x, view.width),
        y: bringIntoView(box.y, box.h, pan.y, view.height - size(ZOOM_BAR)),
    };
};

/** Where wires come into a node: the middle of its header's left edge. */
export const inPort = (at: Point, size: Measure = identity): Point => ({
    x: at.x,
    y: at.y + size(HEAD_H) / 2,
});

/** Where output `out` leaves a node: its row's right edge. */
export const outPort = (
    node: WorkflowNode,
    at: Point,
    out: string,
    size: Measure = identity,
): Point => {
    const index = Math.max(0, outputsOf(node).indexOf(out));
    return {
        x: at.x + NODE_W,
        y: at.y + size(HEAD_H) + size(SUMMARY_H) + (index + 0.5) * size(PORT_H),
    };
};

/** The node a point is over (the topmost: the one drawn last), or none. */
export const nodeAt = (
    workflow: Workflow,
    places: Record<string, Point>,
    point: Point,
    size: Measure = identity,
): string | undefined => {
    const ids = Object.keys(workflow.nodes).reverse();
    return ids.find((id) => {
        const box = boxOf(workflow.nodes[id]!, places[id]!, size);
        return (
            point.x >= box.x &&
            point.x <= box.x + box.w &&
            point.y >= box.y &&
            point.y <= box.y + box.h
        );
    });
};

/** How near an output's dot a drop has to be to land on it. */
const PORT_REACH = 14;

/**
 * Where a wire dragged back from step `into`'s input comes from, dropped at `point`: the output
 * whose dot it's on, or, dropped on a step, that step's first output with no wire yet (its first, if
 * all have one). None on empty space, on `into` itself, or on a step with no outputs.
 */
export const sourceAt = (
    workflow: Workflow,
    places: Record<string, Point>,
    point: Point,
    into: string,
    size: Measure = identity,
): { readonly id: string; readonly out: string } | undefined => {
    for (const id of Object.keys(workflow.nodes).reverse()) {
        if (id === into || !places[id]) continue;
        const node = workflow.nodes[id]!;
        const out = outputsOf(node).find((o) => {
            const at = outPort(node, places[id]!, o, size);
            return Math.hypot(at.x - point.x, at.y - point.y) <= PORT_REACH;
        });
        if (out) return { id, out };
    }
    const id = nodeAt(workflow, places, point, size);
    if (!id || id === into) return undefined;
    const outs = outputsOf(workflow.nodes[id]!);
    const free = outs.find(
        (o) => !workflow.edges.some((e) => e.from === id && (e.out ?? 'next') === o),
    );
    const out = free ?? outs[0];
    return out ? { id, out } : undefined;
};

/** A wire's curve, from an output to an input: the two control points of a cubic Bézier. */
export const wireCurve = (from: Point, to: Point) => {
    const distance = to.x - from.x;
    // A short forward wire should never double back over either card.
    const reach = distance > 0 ? distance / 2 : Math.max(60, -distance / 2);
    return {
        c1: { x: from.x + reach, y: from.y },
        c2: { x: to.x - reach, y: to.y },
    };
};

/** An id for a new node of `type` that no node has: `decide`, `decide-2`, … */
export const newId = (workflow: Workflow, type: NodeType) => {
    if (!(type in workflow.nodes)) return type;
    for (let n = 2; ; n++) if (!(`${type}-${n}` in workflow.nodes)) return `${type}-${n}`;
};

/** What a new node of each kind starts as: enough to save, for you to change. */
export const freshNode = (type: NodeType, at: Point): WorkflowNode => {
    const place = { x: Math.round(at.x), y: Math.round(at.y) };
    switch (type) {
        case 'start':
            return { type, every: '1h', ...place };
        case 'filter':
            return { type, match: 'error|failed', ...place };
        case 'decide':
            return {
                type,
                question: 'How urgent is this?',
                answers: ['urgent', 'routine'],
                ...place,
            };
        case 'if':
            return { type, when: 'state.mode != "away"', ...place };
        case 'agent':
            return {
                type,
                instruction: 'Look into it and tell me what matters: {{event.text}}',
                ...place,
            };
        case 'tool':
            return { type, server: '', tool: '', ...place };
        case 'act':
            return { type, connection: '', action: '', ...place };
        case 'approve':
            return { type, question: 'Go ahead with {{event.text}}?', ...place };
        case 'notify':
            return { type, text: '{{last}}', ...place };
        case 'wait':
            return { type, for: '5m', ...place };
        case 'throttle':
            return { type, every: '10m', ...place };
        case 'repeat':
            return { type, times: 3, ...place };
        case 'remember':
            return { type, name: 'last_event', value: '{{event.text}}', ...place };
        case 'app':
            return {
                type,
                app: '',
                action: 'add',
                record: '{"title": "{{event.text}}", "status": "todo"}',
                ...place,
            };
    }
};

/** The workflow without node `id` and its wires. */
export const withoutNode = (workflow: Workflow, id: string): Workflow => {
    const { [id]: _gone, ...nodes } = workflow.nodes;
    return {
        ...workflow,
        nodes,
        edges: workflow.edges.filter((e) => e.from !== id && e.to !== id),
    };
};

/** The workflow with a wire from `from`'s output `out` to `to`; none twice, none into a start or itself. */
export const withWire = (workflow: Workflow, from: string, out: string, to: string): Workflow => {
    if (from === to || workflow.nodes[to]?.type === 'start') return workflow;
    const same = workflow.edges.some(
        (e) => e.from === from && (e.out ?? 'next') === out && e.to === to,
    );
    if (same) return workflow;
    return {
        ...workflow,
        edges: [...workflow.edges, { from, ...(out === 'next' ? {} : { out }), to }],
    };
};

/** The workflow with node `id` changed. A decide's answers that went away take their wires along. */
export const withNode = (workflow: Workflow, id: string, node: WorkflowNode): Workflow => {
    const outs = new Set(outputsOf(node));
    return {
        ...workflow,
        nodes: { ...workflow.nodes, [id]: node },
        edges: workflow.edges.filter((e) => e.from !== id || outs.has(e.out ?? 'next')),
    };
};
