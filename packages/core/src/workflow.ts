import { Schema } from 'effect';
import type { Workflow } from './workflow-graph';

export * from './workflow-graph';

/**
 * Workflows: what happens to an event, as a graph you draw. Nodes do one thing each (filter, decide,
 * ask an agent, call a tool, ask you, tell you, wait); wires go from a node's named output to the
 * next node, so a step can be skipped, repeated or branched. The daemon runs it (workflows.ts), the
 * desktop app draws it, the TUI lists it, and a package can ship one (`defineWorkflow`).
 */

/** Where a node sits on the canvas, in points. */
const At = { x: Schema.optional(Schema.Number), y: Schema.optional(Schema.Number) };
/** A name of your own for a node, shown instead of its type. */
const Title = { title: Schema.optional(Schema.String) };

export const StartNode = Schema.Struct({
    type: Schema.Literal('start'),
    /** A signal's events start runs: after the signal's own filters, instead of waking its agent. */
    signal: Schema.optional(Schema.String),
    /** Or a run starts this often (`15m`, `1h`, `1d`). */
    every: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const FilterNode = Schema.Struct({
    type: Schema.Literal('filter'),
    /** A pattern the event's text must contain (a regular expression, case ignored). */
    match: Schema.optional(Schema.String),
    /** A pattern that stops the event. */
    ignore: Schema.optional(Schema.String),
    /** A condition on the event and named values, as a signal's `when`. */
    when: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const DecideNode = Schema.Struct({
    type: Schema.Literal('decide'),
    /** What to decide, in your words: "How urgent is this?". */
    question: Schema.String,
    /** The answers; each is an output of its own. `unsure` is one more. */
    answers: Schema.Array(Schema.String),
    /** `provider/model`: a decision model or a chat model. Default: the judge, then triage's. */
    model: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const IfNode = Schema.Struct({
    type: Schema.Literal('if'),
    /** A condition, as a signal's `when`: `details.status = "failed"`, `state.mode != "away"`. */
    when: Schema.String,
    ...Title,
    ...At,
});
export const AgentNode = Schema.Struct({
    type: Schema.Literal('agent'),
    /** What to do, with `{{event.text}}`, `{{last}}`, `{{node-id}}`, `{{state.name}}` filled in. */
    instruction: Schema.String,
    /** Which agent: main (sedge) when left out. */
    agent: Schema.optional(Schema.String),
    /** `provider/model` for this step: the agent's when left out. */
    model: Schema.optional(Schema.String),
    /** `own`: the workflow's own conversation; `each`: a fresh one per run. Default: the agent's. */
    thread: Schema.optional(Schema.Literals(['own', 'each'])),
    ...Title,
    ...At,
});
export const ToolNode = Schema.Struct({
    type: Schema.Literal('tool'),
    /** An MCP server's name in mcp.json, and its tool. */
    server: Schema.String,
    tool: Schema.String,
    /** The arguments, as a JSON object, with `{{…}}` filled in. */
    arguments: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const ActNode = Schema.Struct({
    type: Schema.Literal('act'),
    /** A channel or signal (a connection's name), and one of the actions its kind offers. */
    connection: Schema.String,
    action: Schema.String,
    /** The action's fields, as a JSON object, with `{{…}}` filled in. */
    input: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const ApproveNode = Schema.Struct({
    type: Schema.Literal('approve'),
    /** What to ask you, with `{{…}}` filled in; you answer yes or no on your channels. */
    question: Schema.String,
    /** `model`: a model answers for you; unsure, it asks you after all. Default: you. */
    answeredBy: Schema.optional(Schema.Literals(['me', 'model'])),
    model: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const NotifyNode = Schema.Struct({
    type: Schema.Literal('notify'),
    /** What to tell you, with `{{…}}` filled in. */
    text: Schema.String,
    /** The channel to tell you on (a connection's name); where sedge reaches you, without. */
    channel: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const WaitNode = Schema.Struct({
    type: Schema.Literal('wait'),
    /** How long: `30s`, `5m`, `2h`. */
    for: Schema.String,
    ...Title,
    ...At,
});
export const ThrottleNode = Schema.Struct({
    type: Schema.Literal('throttle'),
    /** At most one run gets through this often (`10m`); the others stop here. */
    every: Schema.String,
    ...Title,
    ...At,
});
export const RepeatNode = Schema.Struct({
    type: Schema.Literal('repeat'),
    /** How many rounds at most (1 to 100): `again` goes back round, then `done` goes on. */
    times: Schema.Number,
    /** A pause before each next round (`3m`). */
    every: Schema.optional(Schema.String),
    /** Stops repeating as soon as this holds, as an If's condition. */
    until: Schema.optional(Schema.String),
    ...Title,
    ...At,
});
export const RememberNode = Schema.Struct({
    type: Schema.Literal('remember'),
    /** A named value (`state.<name>` in conditions), set to `value` with `{{…}}` filled in. */
    name: Schema.String,
    value: Schema.String,
    ...Title,
    ...At,
});

export const AppNode = Schema.Struct({
    type: Schema.Literal('app'),
    /** The app (config `apps`) the step writes into. */
    app: Schema.String,
    /** `add`: puts the records in and goes on. `wait`: and waits until each one is done. */
    action: Schema.Literals(['add', 'wait']),
    /** The record, as JSON with `{{…}}` filled in; an array puts in one each. */
    record: Schema.String,
    /** With `wait`: the agent that works each record; you, when left out. */
    agent: Schema.optional(Schema.String),
    ...Title,
    ...At,
});

export const WorkflowNodeSchema = Schema.Union([
    StartNode,
    FilterNode,
    DecideNode,
    IfNode,
    AgentNode,
    ToolNode,
    ActNode,
    ApproveNode,
    NotifyNode,
    WaitNode,
    ThrottleNode,
    RepeatNode,
    RememberNode,
    AppNode,
]);

export const WorkflowEdgeSchema = Schema.Struct({
    from: Schema.String,
    /** Which of `from`'s outputs (`next` for a node with one). */
    out: Schema.optional(Schema.String),
    to: Schema.String,
});

export const WorkflowSchema = Schema.Struct({
    /** Its name as people read it ("Morning brief"); without one, its key. */
    title: Schema.optional(Schema.String),
    /** One emoji for it, as apps have. */
    icon: Schema.optional(Schema.String),
    /** Its colour, as #rrggbb. */
    color: Schema.optional(Schema.String),
    /** What it's for, in a line. */
    description: Schema.optional(Schema.String),
    /** Off: no new runs start. */
    enabled: Schema.optional(Schema.Boolean),
    /** Fully automatic: a model answers every Ask me; unsure, it asks you after all. */
    automatic: Schema.optional(Schema.Boolean),
    nodes: Schema.Record(Schema.String, WorkflowNodeSchema),
    edges: Schema.Array(WorkflowEdgeSchema),
    /** The package it came from (`sedge install`), when it did. */
    from: Schema.optional(Schema.String),
});

// The schema and the plain types (workflow-graph.ts) describe the same thing.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const schemaMatchesTypes: Same<typeof WorkflowSchema.Type, Workflow> = true;
