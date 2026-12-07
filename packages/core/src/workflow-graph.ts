// Workflows as plain data, and what to do with them: shared by the daemon, the TUI and the desktop
// app (which can't load Effect, so this file imports only what has no imports itself). The schema is workflow.ts.
import { isEmoji } from './emoji';

/** Where a node sits on the canvas, and a name of your own for it. */
interface Placed {
    readonly title?: string | undefined;
    readonly x?: number | undefined;
    readonly y?: number | undefined;
}

export type WorkflowNode = Placed &
    (
        | {
              readonly type: 'start';
              readonly signal?: string | undefined;
              readonly every?: string | undefined;
          }
        | {
              readonly type: 'filter';
              readonly match?: string | undefined;
              readonly ignore?: string | undefined;
              readonly when?: string | undefined;
          }
        | {
              readonly type: 'decide';
              readonly question: string;
              readonly answers: ReadonlyArray<string>;
              readonly model?: string | undefined;
          }
        | { readonly type: 'if'; readonly when: string }
        | {
              readonly type: 'agent';
              readonly instruction: string;
              readonly agent?: string | undefined;
              /** `provider/model` for this step; the agent's when left out. */
              readonly model?: string | undefined;
              readonly thread?: 'own' | 'each' | undefined;
          }
        | {
              readonly type: 'tool';
              readonly server: string;
              readonly tool: string;
              readonly arguments?: string | undefined;
          }
        | {
              /** One of a channel's or signal's actions: post in a Slack channel, send an email. */
              readonly type: 'act';
              readonly connection: string;
              readonly action: string;
              readonly input?: string | undefined;
          }
        | {
              readonly type: 'approve';
              readonly question: string;
              /** `model`: a model answers for you (unsure, it asks you after all). Default: you. */
              readonly answeredBy?: 'me' | 'model' | undefined;
              readonly model?: string | undefined;
          }
        | { readonly type: 'notify'; readonly text: string; readonly channel?: string }
        | { readonly type: 'wait'; readonly for: string }
        | { readonly type: 'throttle'; readonly every: string }
        | {
              /** A loop: `again` goes back round (wire it to the steps to repeat), `done` on. */
              readonly type: 'repeat';
              /** How many rounds at most (1 to 100). */
              readonly times: number;
              /** A pause before each next round (`3m`), like Wait. */
              readonly every?: string | undefined;
              /** Stops repeating as soon as this holds, as an If's condition. */
              readonly until?: string | undefined;
          }
        | { readonly type: 'remember'; readonly name: string; readonly value: string }
        | {
              readonly type: 'app';
              /** The app (config `apps`) the step writes into. */
              readonly app: string;
              /** `add`: puts the records in and goes on. `wait`: and waits until each is done. */
              readonly action: 'add' | 'wait';
              /** The record, as JSON with `{{…}}` filled in; an array puts in one each. */
              readonly record: string;
              /** With `wait`: the agent that works each record; you, when left out. */
              readonly agent?: string | undefined;
          }
    );
export type NodeType = WorkflowNode['type'];

export interface WorkflowEdge {
    readonly from: string;
    /** Which of `from`'s outputs (`next` for a node with one). */
    readonly out?: string | undefined;
    readonly to: string;
}

export interface Workflow {
    /** Its name as people read it ("Morning brief"); without one, its key. */
    readonly title?: string | undefined;
    /** One emoji for it, as apps have. */
    readonly icon?: string | undefined;
    /** Its colour, as #rrggbb. */
    readonly color?: string | undefined;
    readonly description?: string | undefined;
    readonly enabled?: boolean | undefined;
    /** Fully automatic: a model answers every Ask me (unsure, it asks you after all). */
    readonly automatic?: boolean | undefined;
    readonly nodes: Readonly<Record<string, WorkflowNode>>;
    readonly edges: ReadonlyArray<WorkflowEdge>;
    readonly from?: string | undefined;
}

/** Each type's outputs, in order; a decide node's are its answers and `unsure`. */
export const outputsOf = (node: WorkflowNode): ReadonlyArray<string> => {
    switch (node.type) {
        case 'decide':
            return [...node.answers, 'unsure'];
        case 'if':
        case 'approve':
            return ['yes', 'no'];
        case 'agent':
        case 'tool':
        case 'act':
        case 'app':
            return ['next', 'failed'];
        case 'repeat':
            return ['again', 'done'];
        default:
            return ['next'];
    }
};

/** What each type does, in a few words: the canvas's palette and the TUI's outline. */
export const NODE_WORDS: Record<NodeType, { readonly name: string; readonly does: string }> = {
    start: { name: 'Start', does: "a signal's events, or on a schedule" },
    filter: { name: 'Filter', does: 'goes on only when the event matches' },
    decide: { name: 'Decide', does: 'a model picks one answer; each answer is a path' },
    if: { name: 'If', does: 'a condition: yes or no' },
    agent: { name: 'Agent', does: 'an agent does something; its answer goes on' },
    tool: { name: 'Tool', does: "calls an MCP server's tool" },
    act: {
        name: 'Action',
        does: 'a channel or signal does something: posts in Slack, sends an email',
    },
    approve: { name: 'Ask me', does: 'asks you yes or no' },
    notify: { name: 'Tell me', does: 'sends you a message' },
    wait: { name: 'Wait', does: 'goes on after a while' },
    throttle: { name: 'Throttle', does: 'one run per time window; the rest stop' },
    repeat: { name: 'Repeat', does: 'goes back round a number of times, or until a condition' },
    remember: { name: 'Remember', does: 'sets a named value' },
    app: { name: 'App', does: 'puts records in an app, or waits until they are done' },
};

/** The nodes `node`'s output `out` goes to, in the order they were wired. */
export const nextOf = (workflow: Workflow, node: string, out: string): ReadonlyArray<string> =>
    workflow.edges
        .filter((e) => e.from === node && (e.out ?? 'next') === out)
        .map((e) => e.to)
        .filter((to) => to in workflow.nodes);

/** The start nodes a signal's events go to. */
export const startsFor = (workflow: Workflow, signal: string) =>
    Object.entries(workflow.nodes)
        .filter(([, n]) => n.type === 'start' && n.signal === signal)
        .map(([id]) => id);

/** What's wrong with a workflow, so it can't be saved as it is; empty when nothing. */
export const problemsOf = (workflow: Workflow): ReadonlyArray<string> => {
    const problems: Array<string> = [];
    if (workflow.icon !== undefined && !isEmoji(workflow.icon))
        problems.push(`"${workflow.icon}" isn't an icon: give one emoji (☀️, 📬, 🚀).`);
    if (workflow.color !== undefined && !/^#[0-9a-f]{6}$/i.test(workflow.color))
        problems.push(`"${workflow.color}" isn't a colour: write #rrggbb.`);
    const ids = Object.keys(workflow.nodes);
    if (!ids.some((id) => workflow.nodes[id]!.type === 'start'))
        problems.push('It needs a Start: a signal, or a schedule.');
    for (const [id, node] of Object.entries(workflow.nodes)) {
        if (!/^[a-z0-9][a-z0-9-]*$/i.test(id))
            problems.push(`${id}: node ids are letters, digits and dashes.`);
        if (node.type === 'start' && !node.signal && !node.every)
            problems.push(`${id}: say which signal starts it, or how often (every).`);
        if (node.type === 'decide' && node.answers.length < 2)
            problems.push(`${id}: a decision needs two answers or more.`);
        if (node.type === 'app' && !node.app.trim()) problems.push(`${id}: which app?`);
        if (node.type === 'app' && !node.record.trim())
            problems.push(`${id}: say what record to put in ${node.app || 'the app'}.`);
        if (node.type === 'decide' && node.answers.includes('unsure'))
            problems.push(`${id}: "unsure" is always an answer; leave it out.`);
    }
    for (const edge of workflow.edges) {
        const from = workflow.nodes[edge.from];
        if (!from) problems.push(`A wire starts at ${edge.from}, which isn't a node.`);
        else if (!outputsOf(from).includes(edge.out ?? 'next'))
            problems.push(`${edge.from} has no output "${edge.out ?? 'next'}".`);
        if (!workflow.nodes[edge.to])
            problems.push(`A wire goes to ${edge.to}, which isn't a node.`);
        else if (workflow.nodes[edge.to]!.type === 'start')
            problems.push(`Nothing can go into a Start (${edge.to}).`);
    }
    return problems;
};

/** What `{{…}}` can read: the event, each node's output, the last output and named values. */
export interface FillContext {
    readonly event: { readonly text: string; readonly details?: unknown; readonly source: string };
    readonly outputs: Readonly<Record<string, string>>;
    readonly last: string;
    readonly state: Readonly<Record<string, unknown>>;
}

const at = (value: unknown, path: ReadonlyArray<string>): unknown =>
    path.reduce<unknown>(
        (v, key) =>
            v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined,
        value,
    );

/** A node's output as JSON, when it is: `{{tool-1.items}}` reads into a tool's answer. */
const parsed = (text: string): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
};

const shown = (value: unknown) =>
    value === undefined || value === null
        ? ''
        : typeof value === 'string'
          ? value
          : JSON.stringify(value);

/**
 * `template` with `{{event.text}}`, `{{event.details.x}}`, `{{event.source}}`, `{{last}}` (the
 * previous node's output), `{{<node-id>}}` (a node's output) and `{{state.<name>}}` filled in; one
 * that names nothing is left empty.
 */
export const fill = (template: string, context: FillContext) =>
    template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, path: string) => {
        const [head, ...rest] = path.split('.');
        if (head === 'event') return shown(at(context.event, rest));
        if (head === 'last') return context.last;
        if (head === 'state') return shown(at(context.state, rest));
        const output = context.outputs[head!];
        if (output === undefined) return '';
        return rest.length === 0 ? output : shown(at(parsed(output), rest));
    });

/** What a step is set to, in a line, without what kind it is: the canvas shows that above it. */
export const summaryOf = (node: WorkflowNode): string => {
    switch (node.type) {
        case 'start':
            return node.signal
                ? `${node.signal}'s events${node.every ? `, and every ${node.every}` : ''}`
                : `every ${node.every ?? '?'}`;
        case 'filter': {
            const parts = [
                node.match && `matching ${node.match}`,
                node.ignore && `not ${node.ignore}`,
                node.when && `when ${node.when}`,
            ].filter(Boolean);
            return parts.join(', ') || 'lets everything through';
        }
        case 'decide':
            return `${node.question} (${node.answers.join(' / ')} / unsure)${node.model ? ` with ${node.model}` : ''}`;
        case 'if':
            return node.when;
        case 'agent':
            return `${node.agent ?? 'sedge'}${node.model ? ` (${node.model})` : ''}: ${node.instruction}`;
        case 'tool':
            return `${node.server}/${node.tool}${node.arguments ? ` ${node.arguments}` : ''}`;
        case 'act':
            return `${node.connection} ${node.action}${node.input ? ` ${node.input}` : ''}`;
        case 'approve':
            return `${node.answeredBy === 'model' ? `a model answers${node.model ? ` (${node.model})` : ''}: ` : ''}${node.question}`;
        case 'notify':
            return node.channel ? `on ${node.channel}: ${node.text}` : node.text;
        case 'wait':
            return node.for;
        case 'throttle':
            return `one per ${node.every}`;
        case 'repeat':
            return `${node.times} time${node.times === 1 ? '' : 's'}${node.every ? `, every ${node.every}` : ''}${node.until ? `, until ${node.until}` : ''}`;
        case 'remember':
            return `state.${node.name} = ${node.value}`;
        case 'app':
            return node.action === 'wait'
                ? `${node.app}: ${node.record}, until done${node.agent ? ` (${node.agent} works them)` : ' (by you)'}`
                : `${node.app}: ${node.record}`;
    }
};

/** A node in a line: what it is and what it's set to. */
export const describeNode = (node: WorkflowNode): string => {
    const what: Record<WorkflowNode['type'], string> = {
        start: 'Start',
        filter: 'Filter',
        decide: 'Decide',
        if: 'If',
        agent: 'Agent',
        tool: 'Tool',
        act: 'Action',
        approve: 'Ask me',
        notify: 'Tell me',
        wait: 'Wait',
        throttle: 'Throttle',
        repeat: 'Repeat',
        remember: 'Remember',
        app: 'App',
    };
    // An agent step reads "Agent ci: …": its agent is part of its name.
    return node.type === 'agent'
        ? `Agent ${summaryOf(node)}`
        : `${what[node.type]}: ${summaryOf(node)}`;
};

/**
 * The graph as an outline, from each start, a node per line and its outputs indented under it; a
 * node reached before says so instead of repeating (a loop, or two paths that meet).
 */
export const outlineOf = (workflow: Workflow): string => {
    const lines: Array<string> = [];
    const seen = new Set<string>();
    const walk = (id: string, depth: number, via?: string) => {
        const node = workflow.nodes[id];
        const pad = '  '.repeat(depth);
        const label = via && via !== 'next' ? `${via} → ` : '';
        if (!node) return void lines.push(`${pad}${label}${id} (missing)`);
        if (seen.has(id)) return void lines.push(`${pad}${label}↩ ${node.title ?? id}`);
        seen.add(id);
        lines.push(
            `${pad}${label}${node.title ? `${node.title}: ` : ''}${describeNode(node)} [${id}]`,
        );
        for (const out of outputsOf(node))
            for (const to of nextOf(workflow, id, out)) walk(to, depth + 1, out);
    };
    for (const [id, node] of Object.entries(workflow.nodes)) if (node.type === 'start') walk(id, 0);
    const loose = Object.keys(workflow.nodes).filter((id) => !seen.has(id));
    if (loose.length) lines.push(`Not wired to a start: ${loose.join(', ')}`);
    return lines.join('\n');
};

/** What a signal's settings say about its events, for `signalAsWorkflow`. */
export interface SignalSteps {
    readonly instruction?: string | undefined;
    readonly agent?: string | undefined;
    readonly thread?: 'own' | 'each' | 'main' | undefined;
    readonly triage?: boolean | undefined;
    readonly labels?: ReadonlyArray<string> | undefined;
    readonly wakeOn?: ReadonlyArray<string> | undefined;
}

/**
 * A signal's path as a workflow, to open on the canvas and change: its triage or labels become a
 * Decide, then its agent with its instruction. Its own filters, changes and throttle still run
 * before the workflow gets its events; its debounce and batch don't.
 */
export const signalAsWorkflow = (signal: string, steps: SignalSteps): Workflow => {
    const nodes: Record<string, WorkflowNode> = {
        start: { type: 'start', signal, title: `${signal}'s events`, x: 40, y: 80 },
    };
    const edges: Array<WorkflowEdge> = [];
    const agent: WorkflowNode = {
        type: 'agent',
        instruction: steps.instruction ?? 'Tell the user if it matters to them.',
        ...(steps.agent ? { agent: steps.agent } : {}),
        ...(steps.thread === 'own' || steps.thread === 'each' ? { thread: steps.thread } : {}),
        x: steps.labels?.length || steps.triage ? 600 : 320,
        y: 80,
    };
    if (steps.labels?.length) {
        nodes.label = {
            type: 'decide',
            question: 'Which of these fits the event best?',
            answers: steps.labels,
            title: 'Labels',
            x: 320,
            y: 80,
        };
        edges.push({ from: 'start', to: 'label' });
        nodes.agent = agent;
        const waking = steps.wakeOn?.length ? steps.wakeOn : [...steps.labels, 'unsure'];
        for (const label of waking) edges.push({ from: 'label', out: label, to: 'agent' });
    } else if (steps.triage) {
        nodes.triage = {
            type: 'decide',
            question: 'Does this need the agent: something to act on, or to tell the user?',
            answers: ['wake', 'skip'],
            title: 'Triage',
            x: 320,
            y: 80,
        };
        edges.push({ from: 'start', to: 'triage' });
        nodes.agent = agent;
        edges.push({ from: 'triage', out: 'wake', to: 'agent' });
        edges.push({ from: 'triage', out: 'unsure', to: 'agent' });
    } else {
        nodes.agent = agent;
        edges.push({ from: 'start', to: 'agent' });
    }
    return { description: `${signal}'s events, as a workflow.`, nodes, edges };
};

/** A shared workflow's file: `<name>.sflow`, JSON with what's needed to add it elsewhere. */
export const SFLOW = 1;
export const SFLOW_EXTENSION = '.sflow';

/** A workflow as a `.sflow` file's text. */
export const toSflow = (name: string, workflow: Workflow, by: string) =>
    `${JSON.stringify({ sflow: SFLOW, name, by, workflow }, null, 2)}\n`;

/**
 * A `.sflow` file's workflow and its name, or why it can't be read. What it names (signals,
 * agents, MCP servers) may not exist here: saving checks that, as for any workflow.
 */
export const fromSflow = (
    text: string,
): { readonly name: string; readonly workflow: Workflow } | { readonly problem: string } => {
    let file: { sflow?: unknown; name?: unknown; workflow?: unknown };
    try {
        file = JSON.parse(text) as typeof file;
    } catch {
        return { problem: "It isn't a .sflow file: it isn't JSON." };
    }
    if (typeof file !== 'object' || file === null || file.sflow === undefined)
        return { problem: "It isn't a .sflow file." };
    if (typeof file.sflow !== 'number' || file.sflow > SFLOW)
        return { problem: 'It was made by a newer sedge: update sedge to open it.' };
    const workflow = file.workflow as Workflow | undefined;
    if (!workflow || typeof workflow.nodes !== 'object' || !Array.isArray(workflow.edges))
        return { problem: "Its workflow is missing or isn't one." };
    const name =
        typeof file.name === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(file.name)
            ? file.name
            : 'imported';
    // Where it came from is for the file; here it's yours.
    const { from: _from, ...rest } = workflow;
    return { name, workflow: rest };
};

/** The steps that can run before `id`: every step a wire leads from, on the way to it. */
export const upstreamOf = (workflow: Workflow, id: string): ReadonlyArray<string> => {
    const seen = new Set<string>();
    const queue = workflow.edges.filter((e) => e.to === id).map((e) => e.from);
    while (queue.length) {
        const from = queue.shift()!;
        if (seen.has(from) || from === id) continue;
        seen.add(from);
        for (const e of workflow.edges) if (e.to === from) queue.push(e.from);
    }
    return [...seen];
};

/**
 * What a step's text can use, as `{{…}}` to put in it: the event, the step before's output, each
 * step's that can come before it, and the named values (`state`). For the canvas's Insert value…
 */
export const valuesFor = (
    workflow: Workflow,
    id: string,
    state: ReadonlyArray<string> = [],
): ReadonlyArray<{ readonly value: string; readonly label: string; readonly detail: string }> => {
    const before = upstreamOf(workflow, id).filter(
        (step) => workflow.nodes[step]?.type !== 'start',
    );
    return [
        { value: '{{event.text}}', label: 'The event', detail: 'What started the run, as text' },
        {
            value: '{{event.details.}}',
            label: "The event's details",
            detail: 'A field of them: add its name after the dot (event.details.status)',
        },
        ...(before.length
            ? [
                  {
                      value: '{{last}}',
                      label: 'The step before',
                      detail: "Its output: an agent's answer, a tool's, a decision",
                  },
              ]
            : []),
        ...before.map((step) => ({
            value: `{{${step}}}`,
            label: `${workflow.nodes[step]!.title ?? step}'s output`,
            detail: `${describeNode(workflow.nodes[step]!)}${['tool', 'act'].includes(workflow.nodes[step]!.type) ? ' (a field of its JSON: {{' + step + '.name}})' : ''}`,
        })),
        ...state.map((name) => ({
            value: `{{state.${name}}}`,
            label: `state.${name}`,
            detail: 'A named value',
        })),
    ];
};
