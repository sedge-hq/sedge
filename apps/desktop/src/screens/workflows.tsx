// Workflows: what happens to an event, drawn as a graph you edit (Workflows, SaveWorkflow,
// RemoveWorkflow, RunWorkflow, WorkflowRuns, AnswerWorkflow). Nodes sit where you drag them; a wire
// goes from a node's output (a dot on its right) to the node you drop it on. The canvas pans with a
// drag on empty space or the scroll wheel. The node you select is edited on the right; with none
// selected, the right shows the runs, and a run you pick lights the steps it went through. The
// geometry is workflow-canvas.ts; the TUI shows the same graphs as outlines (/workflows).
import { Canvas, cleanup, effect, Scroll as ScrollBox, signal, Text, untracked, View } from 'nsh';
import { AlertDialog, Input } from 'nsh/base';
import fs from 'fs/promises';
import { Paths } from 'sedge-native';
import { chooseFile } from '../projects';
import { Menu, type MenuItem } from 'nsh/desktop';
import {
    describeNode,
    valuesFor,
    NODE_WORDS,
    outputsOf,
    fromSflow,
    SFLOW_EXTENSION,
    signalAsWorkflow,
    toSflow,
    type NodeType,
    type Workflow,
    type WorkflowNode,
} from '../../../../packages/core/src/workflow-graph';
import { apps } from '../apps';
import { holding } from '../drag';
import { Icon } from '../glyphs';
import { Popup } from '../popup';
import { showToast } from '../chatmeta';
import { chooseLook } from '../look-sheet';
import { isPinned, pinsOf, setPin } from '../pins';
import { isArchived, setItemArchived } from '../archive';
import { pinnedFirst } from '../pin-order';
import { screen } from '../shell';
import { emojiOf } from '../apps';
import { Tile } from './apps-page';
import { startChat } from './chat';
import { StarterGallery } from '../starter-gallery';
import { WORKFLOW_STARTERS } from '../../../../packages/core/src/starters';
import {
    agents,
    connections,
    kinds,
    type FieldInfo,
    daemon,
    failure,
    models,
    namedValues,
    status,
    type ConnectionInfo,
    onRefresh,
} from '../store';
import { C, R, S, SEDGE, T, z, DANGER, DANGER_DIM } from '../theme';
import { Button, Header, IconButton, Muted } from '../ui';
import {
    freshNode,
    cardSummary,
    fittedView,
    boxOf,
    revealStep,
    MIN_ZOOM,
    SUMMARY_H,
    NODE_PAD,
    HEAD_H,
    inPort,
    newId,
    NODE_W,
    nodeAt,
    outPort,
    placesOf,
    PORT_H,
    withNode,
    withoutNode,
    withWire,
    sourceAt,
    wireCurve,
    type Point,
} from '../workflow-canvas';
import { Segmented, Switch } from './settings';
import { SidePanel } from '../side-panel';
import { WorkflowChat } from './workflow-chat';
import { askNewAgent } from './new-agent';
import { chooseOption } from '../modelpicker';
import { PickerButton } from '../picker-button';
import { kindChooser } from './connect-form';
import { connectorsTab } from './connectors';

type Info = {
    name: string;
    workflow: Workflow;
    problems: string[];
    running: number;
    waitingForYou: number;
    lastRun?: { at: number; status: string; error?: string };
};
type Run = {
    id: string;
    status: string;
    event: { text: string; source: string };
    at: number;
    finishedAt?: number;
    error?: string;
    question?: string;
    steps: Array<{ node: string; outcome: string; output?: string; at: number }>;
};

const list = signal<Info[] | null>(null);
/** The saved workflows' names, once loaded (⌘K lists them). */
export const workflowNames = () => (list() ?? []).map((w) => w.name);
/** A saved workflow, as the list has it. */
export const workflowOf = (name: string) => list()?.find((w) => w.name === name)?.workflow;
/** A workflow's name as people read it: its title, else its key. */
export const workflowTitle = (name: string) => workflowOf(name)?.title ?? name;
/** The workflow open on the canvas, as saved, and as you're changing it. */
const open = signal<string | null>(null);
export const draft = signal<Workflow | null>(null);
const dirty = signal(false);
const problem = signal('');
const saving = signal(false);
export const selected = signal<string | null>(null);
const pan = signal<Point>({ x: 0, y: 0 });
/** How big the canvas is drawn: 1 is as is. Pan is in canvas points, so it holds across zooms. */
const scale = signal(1);
/** The canvas's size on screen, for zooming to fit. */
const view = signal({ width: 800, height: 600 });
// A fitted graph tracks the available space until the user positions it by hand.
let followSize = true;
const moveView = (to: Point) => {
    followSize = false;
    pan.set(to);
};
const ZOOM = { min: MIN_ZOOM, max: 1.8 };
const clampZoom = (k: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, k));

/** Zooms to `k`, keeping the canvas point under `at` (screen points in the canvas) where it is. */
const zoomTo = (k: number, at: Point = { x: view().width / 2, y: view().height / 2 }) => {
    const next = clampZoom(k);
    const p = pan();
    const point = { x: at.x / scale() - p.x, y: at.y / scale() - p.y };
    scale.set(next);
    moveView({ x: at.x / next - point.x, y: at.y / next - point.y });
};

/** Zooms and pans so every step shows, at most as is. */
const fit = () => {
    const w = draft();
    if (!w) return;
    followSize = true;
    const fitted = fittedView(w, view(), z);
    scale.set(fitted.scale);
    pan.set(fitted.pan);
};

/** The step the pointer is over: a wire dropped there connects to it. */
const over = signal<string | null>(null);

/** A wire being drawn: from which output, to where the pointer is (canvas points). */
const drawing = signal<{ from: string; out: string; to: Point } | null>(null);
/** A wire being drawn back from a step's input (`to`) to the step before it, at `from`. */
const drawingIn = signal<{ to: string; from: Point } | null>(null);
const runs = signal<Run[]>([]);
const litRun = signal<string | null>(null);
/** What the right shows: the selected step, the runs, or the chat with sedge. */
type Pane = 'step' | 'runs' | 'chat';
const pane = signal<Pane>('runs');
// Small windows use the same editor, one view at a time. Keep selection separate
// from navigation so dragging a step never takes the canvas away mid-drag.
const showingPanel = signal(false);
export function showWorkflowPane(tab: Pane | 'canvas') {
    showingPanel.set(tab !== 'canvas');
    if (tab !== 'canvas') pane.set(tab);
}
function editStep(id: string) {
    selected.set(id);
    showWorkflowPane('step');
}
/** sedge saved the open workflow while you had changes of your own: yours stay until you take its. */
const theirs = signal<Workflow | null>(null);
/** What sharing last did: where a file went, or what was opened. */
const shared = signal('');

/** After sedge's turn: the list again, and the open workflow as it saved it, unless you're mid-edit. */
async function takeSedgesVersion() {
    await loadWorkflows();
    const name = open();
    const saved = list()?.find((w) => w.name === name)?.workflow;
    if (!name) {
        const first = list()?.[0];
        if (first) openWorkflow(first.name);
        return;
    }
    if (!saved || JSON.stringify(saved) === JSON.stringify(draft())) return;
    if (dirty()) theirs.set(saved);
    else (draft.set(saved), void loadRuns());
}
const creating = signal(false);

// Kept current with everything else, for the sidebar's pinned workflows and ⌘K.
onRefresh(() => loadWorkflows());

export async function loadWorkflows() {
    try {
        list.set(await daemon.call<Info[]>('Workflows'));
    } catch (e) {
        problem.set(failure(e));
        list.set([]);
    }
}

/** Opens a workflow on the canvas: a saved one, or a new one not saved yet. */
export function openWorkflow(name: string, workflow?: Workflow, node?: string) {
    const saved = list()?.find((w) => w.name === name)?.workflow;
    open.set(name);
    draft.set(workflow ?? saved ?? null);
    dirty.set(!!workflow);
    selected.set(node ?? null);
    showingPanel.set(!!node);
    followSize = true;
    litRun.set(null);
    problem.set('');
    setTimeout(fit, 50);
    void loadRuns();
}

/** A signal's path, opened as a new workflow to change and save (Signals' Open as workflow). */
export function openSignalAsWorkflow(c: ConnectionInfo) {
    const name = `${c.name}-flow`.replace(/[^a-z0-9-]/g, '-');
    openWorkflow(
        name,
        signalAsWorkflow(c.name, {
            instruction: c.instruction ?? undefined,
            triage: c.triage,
            labels: c.labels,
            wakeOn: (c as { wakeOn?: string[] }).wakeOn,
            agent: (c as { agent?: string | null }).agent ?? undefined,
        }),
    );
}

async function loadRuns() {
    const name = open();
    if (!name || !list()?.some((w) => w.name === name)) return runs.set([]);
    try {
        runs.set(await daemon.call<Run[]>('WorkflowRuns', { name, limit: 20 }));
    } catch {
        // The list stays as it was; the next look tries again.
    }
}

const change = (next: Workflow) => (draft.set(next), dirty.set(true));
// Selecting a step shows it on the right; unselecting goes back to the runs.
effect(() => {
    if (selected()) pane.set('step');
    else if (untracked(pane) === 'step') pane.set('runs');
});
const changeNode = (id: string, node: WorkflowNode) => change(withNode(draft()!, id, node));

/** Every node with its place written in, so the canvas looks the same next time. */
const placed = (workflow: Workflow): Workflow => {
    const places = placesOf(workflow, z);
    return {
        ...workflow,
        nodes: Object.fromEntries(
            Object.entries(workflow.nodes).map(([id, n]) => [id, { ...n, ...places[id] }]),
        ),
    };
};

async function save() {
    const name = open();
    const workflow = draft();
    if (!name || !workflow) return;
    saving.set(true);
    problem.set('');
    try {
        await daemon.call('SaveWorkflow', { name, workflow: placed(workflow) });
        dirty.set(false);
        await loadWorkflows();
    } catch (e) {
        problem.set(failure(e));
    } finally {
        saving.set(false);
    }
}

/** Test run: the event to run with, as you write it; null while the sheet is closed. */
const testing = signal<{ text: string; details: string; problem: string } | null>(null);

/** Opens Test run with the last run's event to start from. */
const startTest = () =>
    testing.set({
        text: runs()[0]?.event.text ?? '',
        details: '{\n  \n}',
        problem: '',
    });

/** Test run's Write one: a model writing an event, while it does. */
const writing = signal(false);

/** Fills Test run with an event a model writes from the workflow, its signal and recent events. */
async function writeTestEvent() {
    const name = open();
    if (!name || !testing() || writing()) return;
    writing.set(true);
    try {
        const sample = await daemon.call<{ text: string; details: Record<string, unknown> }>(
            'SampleWorkflowEvent',
            { name },
        );
        const t = testing();
        if (t)
            testing.set({
                text: sample.text,
                details: JSON.stringify(sample.details, null, 2),
                problem: '',
            });
    } catch (e) {
        const t = testing();
        if (t) testing.set({ ...t, problem: failure(e) });
    } finally {
        writing.set(false);
    }
}

/** Runs the open workflow with the event in Test run, then shows its runs. */
async function testRun() {
    const name = open();
    const t = testing();
    if (!name || !t) return;
    let details: Record<string, unknown> = {};
    if (t.details.trim() && t.details.replace(/[\s{}]/g, '')) {
        try {
            const parsed = JSON.parse(t.details) as unknown;
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
            details = parsed as Record<string, unknown>;
        } catch {
            return testing.set({ ...t, problem: 'The fields are JSON: {"status": "failed"}.' });
        }
    }
    try {
        await daemon.call('RunWorkflow', {
            name,
            text: t.text.trim() || `Test run, ${new Date().toLocaleTimeString()}`,
            details,
        });
        testing.set(null);
        showWorkflowPane('runs');
        selected.set(null);
        setTimeout(() => void loadRuns(), 800);
    } catch (e) {
        testing.set({ ...t, problem: failure(e) });
    }
}

/** Test run: write the event a run starts with, and watch where it goes. */
function TestRunSheet() {
    const t = () => testing()!;
    const field = (multiline: boolean) =>
        ({
            fontSize: T.ui,
            paddingHorizontal: S.sm,
            paddingVertical: S.sm,
            borderWidth: 1,
            borderColor: C().border,
            borderRadius: R.sm,
            backgroundColor: C().sunken,
            color: C().fg,
            placeholderColor: C().fg3,
            ...(multiline ? { height: z(110), fontFamily: 'monospace' } : {}),
        }) as const;
    return (
        <Popup
            label="Test run"
            onClose={() => testing.set(null)}
            width={520}
            backdropCloses={false}
            style={{ padding: S.xl, gap: S.md }}
        >
            <View style={{ gap: z(4) }}>
                <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                    Test run
                </Text>
                <Muted>
                    Runs this workflow with an event you write, as its signal would send one; Runs
                    shows each step it took, lit on the canvas. Its steps do what they do (an Ask me
                    asks, a Tell me tells you).
                </Muted>
            </View>
            <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                The event's text
            </Text>
            <Input
                autoFocus
                multiline
                value={t().text}
                placeholder="What its signal would send: a new email, a failed build, a price"
                onChange={({ value }) => testing.set({ ...t(), text: value })}
                style={{ ...field(false), height: z(64) }}
            />
            <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                Its fields (optional, JSON): what conditions and {'{{event.details.x}}'} read
            </Text>
            <Input
                multiline
                value={t().details}
                onChange={({ value }) => testing.set({ ...t(), details: value, problem: '' })}
                style={field(true)}
            />
            <If when={t().problem}>
                <Text style={{ fontSize: T.meta, color: DANGER }}>{t().problem}</Text>
            </If>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <Button
                    label={writing() ? 'Writing one' : 'Write one'}
                    disabled={writing()}
                    onPress={() => void writeTestEvent()}
                />
                <Muted>A model writes one that fits, from the signal's latest events.</Muted>
                <View style={{ flex: 1 }} />
                <Button label="Cancel" onPress={() => testing.set(null)} />
                <Button label="Run it" tone="primary" onPress={() => void testRun()} />
            </View>
        </Popup>
    );
}

async function runNow() {
    const name = open();
    if (!name) return;
    try {
        await daemon.call('RunWorkflow', {
            name,
            text: `Run by hand from the app, ${new Date().toLocaleTimeString()}`,
        });
        showWorkflowPane('runs');
        selected.set(null);
        setTimeout(() => void loadRuns(), 800);
    } catch (e) {
        problem.set(failure(e));
    }
}

/**
 * Changes a saved workflow's title, icon, colour or on/off and saves it, without what you're
 * drawing: the open draft takes the same change and stays as dirty as it was.
 */
export async function updateWorkflow(name: string, change: Partial<Workflow>) {
    const saved = workflowOf(name);
    if (!saved) {
        if (open() === name && draft()) draft.set({ ...draft()!, ...change });
        return;
    }
    await daemon.call('SaveWorkflow', { name, workflow: { ...saved, ...change } });
    if (open() === name && draft()) draft.set({ ...draft()!, ...change });
    await loadWorkflows();
}

export const setWorkflowLook = (name: string, look: { icon?: string; color?: string }) =>
    updateWorkflow(name, look);

/** Starts a run now, by hand. */
async function runWorkflow(name: string) {
    try {
        await daemon.call('RunWorkflow', {
            name,
            text: `Run by hand from the app, ${new Date().toLocaleTimeString()}`,
        });
        setTimeout(() => void loadRuns(), 800);
    } catch (e) {
        showToast(failure(e));
    }
}

/** Archives a workflow: out of the lists, and turned off so nothing hidden runs; back, it stays off. */
async function archiveWorkflow(name: string, on: boolean) {
    if (on && workflowOf(name)?.enabled !== false)
        await updateWorkflow(name, { enabled: false }).catch((e) => showToast(failure(e)));
    setItemArchived('workflows', name, workflowTitle(name), on);
    if (on && open() === name) closeOpen();
}

/** Removes a workflow, after asking; its unfinished runs stop. */
async function removeWorkflow(name: string) {
    const { action } = await AlertDialog.show({
        title: `Delete “${workflowTitle(name)}”?`,
        description: "Its unfinished runs stop. This can't be undone.",
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'remove', label: 'Delete', role: 'destructive' },
        ],
    });
    if (action !== 'remove') return;
    if (open() !== name) openWorkflow(name);
    await removeOpen();
}

/** Asks for a new title. */
async function renameWorkflowAsk(name: string) {
    const { action, value } = await AlertDialog.show({
        title: 'Rename workflow',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'ok', label: 'Rename', role: 'default' },
        ],
        input: { defaultValue: workflowTitle(name), required: true, selectTextOnFocus: true },
    });
    if (action === 'ok' && value?.trim())
        void updateWorkflow(name, { title: value.trim() }).catch((e) => showToast(failure(e)));
}

/** One workflow's menu: on its tile, in the sidebar, and its More button. */
export const workflowMenu = (name: string): MenuItem[] => {
    const w = workflowOf(name);
    const pinned = isPinned('workflows', name);
    const archived = isArchived('workflows', name);
    return [
        { label: 'Open', onSelect: () => (screen.set('workflows'), openWorkflow(name)) },
        { label: 'Run now', disabled: !w, onSelect: () => void runWorkflow(name) },
        {
            label: 'Test run',
            disabled: !w,
            onSelect: () => (screen.set('workflows'), openWorkflow(name), startTest()),
        },
        {
            label: w?.enabled === false ? 'Turn on' : 'Turn off',
            disabled: !w,
            onSelect: () =>
                void updateWorkflow(name, {
                    enabled: w?.enabled === false ? undefined : false,
                }).catch((e) => showToast(failure(e))),
        },
        {
            label: `Export as ${SFLOW_EXTENSION}`,
            onSelect: () => (openWorkflow(name), void exportOpen()),
        },
        ...shareMenu().slice(1),
        { type: 'separator' },
        { label: 'Rename', onSelect: () => void renameWorkflowAsk(name) },
        { label: 'Icon and colour', onSelect: () => chooseLook('workflow', name) },
        { label: pinned ? 'Unpin' : 'Pin', onSelect: () => setPin('workflows', name, !pinned) },
        { type: 'separator' },
        {
            label: archived ? 'Unarchive' : 'Archive',
            onSelect: () => void archiveWorkflow(name, !archived),
        },
        { label: 'Delete', destructive: true, onSelect: () => void removeWorkflow(name) },
    ];
};

async function removeOpen() {
    const name = open();
    if (!name) return;
    if (list()?.some((w) => w.name === name)) {
        try {
            await daemon.call('RemoveWorkflow', { name });
        } catch (e) {
            return problem.set(failure(e));
        }
    }
    open.set(null);
    draft.set(null);
    await loadWorkflows();
}

/** The nodes a run went through, and how: lit on the canvas. */
const litSteps = () => {
    const run = runs().find((r) => r.id === litRun());
    const steps = new Map<string, string>();
    for (const s of run?.steps ?? []) steps.set(s.node, s.outcome);
    return steps;
};
const stepColor = (outcome: string) =>
    /^(stopped|throttled|failed|skipped)|fail/i.test(outcome)
        ? DANGER
        : /^(asked|waiting)/.test(outcome)
          ? '#d29922'
          : SEDGE;

// ── The canvas ─────────────────────────────────────────────────────────────────────────────────

/** A node: its header (drag it to move), what it does, and its outputs (drag one to wire it). */
function NodeCard(props: { id: string }) {
    const node = () => draft()!.nodes[props.id]!;
    const at = () => placesOf(draft()!, z)[props.id]!;
    let from: Point = { x: 0, y: 0 };
    const move = holding({
        grant: () => {
            from = at();
            selected.set(props.id);
        },
        move: (dx, dy) => {
            followSize = false;
            changeNode(props.id, {
                ...node(),
                x: Math.round(from.x + dx / scale()),
                y: Math.round(from.y + dy / scale()),
            });
        },
    });
    const lit = () => litSteps().get(props.id);
    const isSelected = () => selected() === props.id;
    // From its input, a wire back to the step that comes before it (a Repeat's again, say).
    const input = () => inPort(at(), z);
    const back = holding({
        grant: () => drawingIn.set({ to: props.id, from: input() }),
        move: (dx, dy) =>
            drawingIn.set({
                to: props.id,
                from: { x: input().x + dx / scale(), y: input().y + dy / scale() },
            }),
        release: (dx, dy) => {
            drawingIn.set(null);
            const point = { x: input().x + dx / scale(), y: input().y + dy / scale() };
            const source = sourceAt(draft()!, placesOf(draft()!, z), point, props.id, z);
            if (source) change(withWire(draft()!, source.id, source.out, props.id));
        },
    });
    return (
        <View
            style={{
                position: 'absolute',
                left: at().x + pan().x,
                top: at().y + pan().y,
                width: NODE_W,
                borderRadius: R.md,
                borderWidth: isSelected() || lit() ? 2 : 1,
                borderColor: lit() ? stepColor(lit()!) : isSelected() ? SEDGE : C().border,
                backgroundColor: C().raised,
                boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
            }}
            onContextMenu={(e) => void Menu.popup(nodeMenu(props.id), e.pagePosition)}
            accessibilityLabel={`${NODE_WORDS[node().type].name} ${props.id}`}
            testID={`step:${props.id}`}
            // Anywhere on it but an output moves it (an output's drag is its own).
            {...move.panHandlers}
            onPress={() => editStep(props.id)}
        >
            {/* Its input: where wires come in (a Start has none). Filled while a wire is over it. */}
            <If when={node().type !== 'start'}>
                <View
                    testID={`input:${props.id}`}
                    {...back.panHandlers}
                    tooltip="Drop a wire on this step to connect it, or drag from here to the step that comes before"
                    style={{
                        position: 'absolute',
                        left: z(-7),
                        top: z(HEAD_H / 2 - 6),
                        width: z(12),
                        height: z(12),
                        borderRadius: R.round(z(12)),
                        borderWidth: 2,
                        borderColor: SEDGE,
                        backgroundColor:
                            drawing() && over() === props.id
                                ? SEDGE
                                : draft()!.edges.some((e) => e.to === props.id)
                                  ? SEDGE
                                  : C().raised,
                    }}
                />
            </If>
            <View
                style={{
                    height: z(HEAD_H),
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    paddingHorizontal: S.sm,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                    cursor: 'grab',
                }}
            >
                <Icon name={ICONS[node().type]} size={13} />
                <Text
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        fontWeight: '600',
                        color: C().fg,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {node().title ?? NODE_WORDS[node().type].name}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.id}</Text>
            </View>
            <View style={{ paddingHorizontal: S.sm, paddingTop: z(6), height: z(SUMMARY_H) }}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        numberOfLines: 2,
                        textOverflow: 'ellipsis',
                    }}
                    tooltip={lit() ? `This run: ${lit()}` : describeNode(node())}
                >
                    {lit() ??
                        cardSummary(
                            node(),
                            (name) => apps().find((app) => app.name === name)?.entry.title,
                        )}
                </Text>
            </View>
            <Each of={outputsOf(node())} key={(o: string) => o}>
                {(out) => <Port id={props.id} out={out()} />}
            </Each>
            <View style={{ height: z(NODE_PAD) }} />
        </View>
    );
}

/** An output: its name, and the dot a wire starts from. */
function Port(props: { id: string; out: string }) {
    const node = () => draft()!.nodes[props.id]!;
    const start = () => outPort(node(), placesOf(draft()!, z)[props.id]!, props.out, z);
    const end = (dx: number, dy: number) => ({
        x: start().x + dx / scale(),
        y: start().y + dy / scale(),
    });
    const wire = holding({
        grant: () => drawing.set({ from: props.id, out: props.out, to: start() }),
        move: (dx, dy) => {
            const to = end(dx, dy);
            drawing.set({ from: props.id, out: props.out, to });
            over.set(nodeAt(draft()!, placesOf(draft()!, z), to, z) ?? null);
        },
        release: (dx, dy) => {
            drawing.set(null);
            over.set(null);
            const point = end(dx, dy);
            const to = nodeAt(draft()!, placesOf(draft()!, z), point, z);
            if (to) return change(withWire(draft()!, props.id, props.out, to));
            // A click on the dot, or a drop on nothing far away: which step goes there, wired.
            if (Math.hypot(dx, dy) < 6) return;
            chooseStep({ x: point.x, y: point.y - 20 }, (id) =>
                change(withWire(draft()!, props.id, props.out, id)),
            );
        },
    });
    const wired = () =>
        draft()!.edges.some((e) => e.from === props.id && (e.out ?? 'next') === props.out);
    return (
        <View
            style={{
                height: z(PORT_H),
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'flex-end',
                paddingRight: z(2),
                gap: z(6),
            }}
        >
            <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.out}</Text>
            <View
                testID={`port:${props.id}:${props.out}`}
                {...wire.panHandlers}
                tooltip={`Drag to the step that comes after "${props.out}"`}
                style={{
                    width: z(12),
                    height: z(12),
                    marginRight: z(-8),
                    borderRadius: R.round(z(12)),
                    borderWidth: 2,
                    borderColor: SEDGE,
                    backgroundColor: wired() ? SEDGE : C().raised,
                    cursor: 'crosshair',
                }}
            />
        </View>
    );
}

/** The wires and the dotted ground under the nodes. */
function Wires() {
    return (
        <Canvas
            style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
            draw={(cx, size) => {
                const w = draft();
                if (!w) return;
                const p = pan();
                cx.fillStyle = C().border;
                const step = 24;
                for (let x = ((p.x % step) + step) % step; x < size.width; x += step)
                    for (let y = ((p.y % step) + step) % step; y < size.height; y += step)
                        cx.fillRect(x, y, 1.5, 1.5);
                const places = placesOf(w, z);
                const lit = litSteps();
                const curve = (a: Point, b: Point, color: string, width: number) => {
                    const { c1, c2 } = wireCurve(a, b);
                    cx.strokeStyle = color;
                    cx.lineWidth = width;
                    cx.beginPath();
                    cx.moveTo(a.x + p.x, a.y + p.y);
                    cx.bezierCurveTo(
                        c1.x + p.x,
                        c1.y + p.y,
                        c2.x + p.x,
                        c2.y + p.y,
                        b.x + p.x,
                        b.y + p.y,
                    );
                    cx.stroke();
                };
                for (const e of w.edges) {
                    const from = w.nodes[e.from];
                    if (!from || !places[e.from] || !places[e.to]) continue;
                    const went = lit.has(e.from) && lit.has(e.to);
                    curve(
                        outPort(from, places[e.from]!, e.out ?? 'next', z),
                        inPort(places[e.to]!, z),
                        went ? SEDGE : C().fg3,
                        went ? 2.5 : 1.5,
                    );
                }
                const back = drawingIn();
                if (back && places[back.to])
                    curve(back.from, inPort(places[back.to]!, z), SEDGE, 2);
                const live = drawing();
                if (live && w.nodes[live.from])
                    curve(
                        outPort(w.nodes[live.from]!, places[live.from]!, live.out, z),
                        live.to,
                        SEDGE,
                        2,
                    );
            }}
        />
    );
}

export function Board() {
    const nodes = () => Object.keys(draft()?.nodes ?? {});
    /** A canvas point from a point in the board. */
    const canvasAt = (at: Point) => ({ x: at.x / scale() - pan().x, y: at.y / scale() - pan().y });
    let from: Point = { x: 0, y: 0 };
    const ground = holding({
        grant: () => (from = pan()),
        move: (dx, dy) => moveView({ x: from.x + dx / scale(), y: from.y + dy / scale() }),
        // A click on empty space, not a drag: nothing selected.
        release: (dx, dy) => Math.hypot(dx, dy) < 4 && selected.set(null),
    });
    return (
        <View
            {...ground.panHandlers}
            testID="workflow-board"
            onLayout={(e) => {
                const { width, height } = e.bounds.size;
                if (!width || !height || (width === view().width && height === view().height))
                    return;
                view.set({ width, height });
                if (followSize) fit();
            }}
            onWheel={(e) =>
                // ⌘ or Ctrl with the wheel zooms (some systems send a touchpad pinch so); else it pans.
                e.modifiers.platform || e.modifiers.control
                    ? zoomTo(scale() * (1 - e.delta.y / 300), e.position)
                    : moveView({
                          x: pan().x - e.delta.x / scale(),
                          y: pan().y - e.delta.y / scale(),
                      })
            }
            onPinch={(e) => zoomTo(scale() * (1 + e.delta), e.position)}
            onContextMenu={(e) => void Menu.popup(boardMenu(canvasAt(e.position)), e.pagePosition)}
            style={{ flex: 1, overflow: 'hidden', backgroundColor: C().sunken, cursor: 'grab' }}
        >
            {/* Drawn at canvas size, then scaled: what's inside works in canvas points. */}
            <View
                style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: view().width / scale(),
                    height: view().height / scale(),
                    transform: [{ scale: scale() }],
                    transformOrigin: [0, 0],
                }}
            >
                <Wires />
                <Each of={nodes()} key={(id: string) => id}>
                    {(id) => <NodeCard id={id()} />}
                </Each>
            </View>
            <If when={nodes().length === 0}>
                <View style={{ position: 'absolute', left: S.xl, top: S.xl }}>
                    <Muted>
                        Add a step to start (right-click, or Add step…): a Start, then what happens.
                    </Muted>
                </View>
            </If>
            <View
                style={{
                    position: 'absolute',
                    right: S.sm,
                    bottom: S.sm,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: z(4),
                }}
            >
                <Button label="−" onPress={() => zoomTo(scale() / 1.2)} />
                <Text
                    style={{ width: z(44), textAlign: 'center', fontSize: T.meta, color: C().fg2 }}
                >
                    {`${Math.round(scale() * 100)}%`}
                </Text>
                <Button label="+" onPress={() => zoomTo(scale() * 1.2)} />
                <Button label="Fit" onPress={fit} />
            </View>
        </View>
    );
}

/** A step of `type` added at `at` (canvas points), selected. */
const addStep = (type: NodeType, at: Point) => {
    const w = draft()!;
    const id = newId(w, type);
    const node = freshNode(type, at);
    change({ ...w, nodes: { ...w.nodes, [id]: node } });
    moveView(revealStep(boxOf(node, at, z), view(), pan(), scale(), z));
    editStep(id);
    return id;
};

/** Every step where it was laid out from scratch: columns by distance from a start. */
const tidy = () => {
    const w = draft()!;
    const loose = Object.fromEntries(
        Object.entries(w.nodes).map(([id, n]) => {
            const { x: _x, y: _y, ...rest } = n;
            return [id, rest as WorkflowNode];
        }),
    );
    change({ ...w, nodes: loose });
    setTimeout(fit, 30);
};

/** Right-click on empty canvas: add any step there, tidy up, fit. */
const boardMenu = (at: Point): MenuItem[] => [
    {
        label: 'Add step here',
        submenu: (Object.keys(NODE_WORDS) as NodeType[]).map((t) => ({
            label: `${NODE_WORDS[t].name}: ${NODE_WORDS[t].does}`,
            onSelect: () => addStep(t, at),
        })),
    },
    { type: 'separator' },
    { label: 'Tidy up', onSelect: tidy },
    { label: 'Fit to view', onSelect: fit },
];

/** Right-click on a step: edit, duplicate, unwire, remove. */
const nodeMenu = (id: string): MenuItem[] => {
    const w = draft()!;
    const node = w.nodes[id]!;
    const at = placesOf(w, z)[id]!;
    return [
        { label: 'Edit', onSelect: () => editStep(id) },
        {
            label: 'Duplicate',
            onSelect: () => {
                const copy = newId(w, node.type);
                change({
                    ...w,
                    nodes: { ...w.nodes, [copy]: { ...node, x: at.x + 30, y: at.y + 30 } },
                });
                editStep(copy);
            },
        },
        {
            label: 'Unwire',
            disabled: !w.edges.some((e) => e.from === id || e.to === id),
            onSelect: () =>
                change({ ...w, edges: w.edges.filter((e) => e.from !== id && e.to !== id) }),
        },
        { type: 'separator' },
        {
            label: 'Remove step',
            onSelect: () => (change(withoutNode(w, id)), selected() === id && selected.set(null)),
        },
    ];
};

const ICONS: Record<NodeType, Parameters<typeof Icon>[0]['name']> = {
    start: 'signal',
    filter: 'sliders',
    decide: 'brain',
    if: 'branch',
    agent: 'agent',
    tool: 'plug',
    act: 'send',
    approve: 'shield',
    notify: 'chat',
    wait: 'gauge',
    throttle: 'gauge',
    repeat: 'retry',
    remember: 'memory',
    app: 'panel',
};

// ── Editing a node ─────────────────────────────────────────────────────────────────────────────

function Field(props: {
    label: string;
    help?: string;
    value: string;
    placeholder?: string;
    onChange: (v: string) => void;
    /** What `{{…}}` the field can use: Insert value… offers them, searchable, and adds the one picked. */
    values?: () => Array<{ value: string; label: string; detail?: string }>;
}) {
    return (
        <View style={{ gap: z(4) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <Text style={{ flex: 1, fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                    {props.label}
                </Text>
                <If when={props.values}>
                    <Button
                        label="Insert value"
                        onPress={() =>
                            chooseOption('Insert a value', props.values!(), null, (v) =>
                                props.onChange(`${props.value}${v}`),
                            )
                        }
                    />
                </If>
            </View>
            <If when={props.help}>
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.help!}</Text>
            </If>
            <Input
                value={props.value}
                placeholder={props.placeholder ?? ''}
                onChange={({ value }) => props.onChange(value)}
                style={{
                    fontSize: T.ui,
                    paddingHorizontal: S.sm,
                    paddingVertical: z(6),
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    color: C().fg,
                    backgroundColor: C().sunken,
                    placeholderColor: C().fg3,
                }}
            />
        </View>
    );
}

/** One of `options`, from the shared chooser: type to search, ↑↓, Return. */
function Choices(props: {
    title: string;
    options: Array<string | { value: string; label: string; detail?: string }>;
    value: string | undefined;
    onPick: (v: string) => void;
    placeholder?: string;
}) {
    const options = () =>
        props.options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
    return (
        <PickerButton
            title={props.title}
            options={options}
            value={props.value || undefined}
            placeholder={props.placeholder ?? 'Choose…'}
            onPick={props.onPick}
        />
    );
}

/** The agent picker's last choice: make one, and use it for this step. */
const NEW_AGENT = '\u0000new';
/** A picker's last choice that connects something new (a signal, a channel, an MCP server). */
const CONNECT = '\u0000connect';

// A Tool step's server and tool, picked from the MCP servers the daemon connected.
type McpServerInfo = { name: string; status: string };
type McpToolInfo = { name: string; description: string };
const mcpServers = signal<McpServerInfo[] | null>(null);
const mcpTools = signal<{ server: string; tools: McpToolInfo[] | string } | null>(null);
const loadMcpServers = () =>
    void daemon.call<McpServerInfo[]>('McpServers').then(
        (servers) => mcpServers.set(servers),
        () => mcpServers.set([]),
    );
const loadMcpTools = (server: string) => {
    if (!server || !mcpServers()?.some((s) => s.name === server)) return mcpTools.set(null);
    if (mcpTools()?.server === server) return;
    void daemon.call<McpToolInfo[]>('McpTools', { server }).then(
        (tools) => mcpTools.set({ server, tools }),
        (e: unknown) => mcpTools.set({ server, tools: e instanceof Error ? e.message : String(e) }),
    );
};
/** Connectors, on its MCP servers: where one is added or signed in to. */
const addMcpServer = () => {
    connectorsTab.set('MCP servers');
    screen.set('connectors');
};

const TEMPLATES =
    'Use {{event.text}}, {{last}} (the step before), {{<step id>}} or {{state.name}}.';

export function Inspector(props: { id: string }) {
    const node = () => draft()!.nodes[props.id];
    const set = (patch: Record<string, unknown>) =>
        changeNode(props.id, { ...node()!, ...patch } as WorkflowNode);
    const text = (key: string) => {
        const value = (node() as unknown as Record<string, unknown>)[key];
        return typeof value === 'string' ? value : '';
    };
    const optional = (key: string) => (v: string) => set({ [key]: v.trim() ? v : undefined });
    const signals = () =>
        connections()
            .filter((c) => c.type === 'signal')
            .map((c) => c.name);
    const channels = () =>
        connections()
            .filter((c) => c.type === 'channel')
            .map((c) => ({ value: c.name, label: c.name, detail: c.kind }));
    // A Tool step lists the servers, then the tools of the one it names.
    effect(() => {
        if (node()?.type !== 'tool') return;
        if (untracked(mcpServers) === null) loadMcpServers();
        const server = text('server');
        if (mcpServers()) untracked(() => loadMcpTools(server));
    });
    // An Action step: the connections whose kinds offer actions, then the chosen one's actions.
    const kindOf = (connection: string) =>
        kinds().find((k) => k.name === connections().find((c) => c.name === connection)?.kind);
    const actors = () =>
        connections()
            .filter((c) => (kindOf(c.name)?.actions?.length ?? 0) > 0)
            .map((c) => ({ value: c.name, label: c.name, detail: `${c.kind} ${c.type}` }));
    const actionsOf = () => kindOf(text('connection'))?.actions ?? [];
    const actionOf = () => actionsOf().find((a) => a.name === text('action'));
    /** The Action's fields, as the JSON object its input is (empty while it isn't one). */
    const inputOf = (): Record<string, unknown> => {
        try {
            const parsed = JSON.parse(text('input') || '{}') as unknown;
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)
                : {};
        } catch {
            return {};
        }
    };
    const setInput = (field: string, value: string) => {
        const next = { ...inputOf() };
        if (value.trim()) next[field] = value;
        else delete next[field];
        set({ input: Object.keys(next).length ? JSON.stringify(next) : undefined });
    };
    /** Why the server's tools couldn't be listed, when they couldn't. */
    const toolsProblem = () => {
        const t = mcpTools()?.tools;
        return typeof t === 'string' ? t : '';
    };
    /** An Action field's value as its text box shows it: as written, or JSON for a list. */
    const fieldText = (value: unknown) =>
        value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
    const toolChoices = () => {
        const t = mcpTools()?.tools;
        return Array.isArray(t)
            ? t.map((x) => ({
                  value: x.name,
                  label: x.name,
                  detail: x.description.split('\n')[0],
              }))
            : [];
    };
    const agentNames = () => [
        'main',
        ...agents()
            .map((a) => a.name)
            .filter((n) => n !== 'main'),
    ];
    const deciders = () =>
        (models()?.decision ?? []).map((m) => ({
            value: m.id,
            label: m.name,
            detail: `decision model · ${m.id}`,
        }));
    const chatModels = () =>
        (models()?.available ?? []).map((m) => ({ value: m.id, label: m.name, detail: m.id }));
    const wires = () => draft()!.edges.filter((e) => e.from === props.id);
    /** What this step's text can use: the event, the steps before it, the named values. */
    const valuesHere = () =>
        valuesFor(
            draft()!,
            props.id,
            namedValues().map((v) => v.name),
        ).map((v) => ({ ...v }));
    return (
        <If when={node()}>
            <View style={{ gap: S.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <Icon name={ICONS[node()!.type]} size={15} />
                    <Text style={{ flex: 1, fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        {NODE_WORDS[node()!.type].name}
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.id}</Text>
                </View>
                <Muted>{NODE_WORDS[node()!.type].does}</Muted>
                <Field
                    label="Name"
                    help="Yours, shown on the step."
                    value={text('title')}
                    onChange={optional('title')}
                />
                {/* What each kind is set to. */}
                <If when={node()!.type === 'start'}>
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Signal
                    </Text>
                    <Choices
                        title="Which signal starts it"
                        placeholder="A signal's events start runs"
                        options={[
                            ...signals(),
                            {
                                value: CONNECT,
                                label: 'Connect a signal',
                                detail: 'A webhook, a feed, a folder, GitHub and more',
                            },
                        ]}
                        value={text('signal')}
                        onPick={(v) =>
                            v === CONNECT ? kindChooser.set('signal') : set({ signal: v })
                        }
                    />
                    <Field
                        label="Every"
                        help="Or a run this often: 15m, 1h, 1d."
                        value={text('every')}
                        onChange={optional('every')}
                    />
                </If>
                <If when={node()!.type === 'filter'}>
                    <Field
                        label="Only events matching"
                        value={text('match')}
                        placeholder="error|failed"
                        onChange={optional('match')}
                    />
                    <Field
                        label="Not events matching"
                        value={text('ignore')}
                        placeholder="~$|\.tmp$"
                        onChange={optional('ignore')}
                    />
                    <Field
                        label="Only when"
                        value={text('when')}
                        placeholder='state.mode != "away"'
                        onChange={optional('when')}
                    />
                </If>
                <If when={node()!.type === 'if'}>
                    <Field
                        label="When"
                        help="Yes when it holds, no when it doesn't."
                        value={text('when')}
                        onChange={(v) => set({ when: v })}
                    />
                </If>
                <If when={node()!.type === 'decide'}>
                    <Field
                        label="Question"
                        help={TEMPLATES}
                        values={valuesHere}
                        value={text('question')}
                        onChange={(v) => set({ question: v })}
                    />
                    <Field
                        label="Answers"
                        help="Each is a path of its own; unsure is one more."
                        value={(node() as { answers?: string[] }).answers?.join(', ') ?? ''}
                        onChange={(v) =>
                            set({
                                answers: v
                                    .split(',')
                                    .map((a) => a.trim())
                                    .filter((a) => a && a !== 'unsure'),
                            })
                        }
                    />
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Model
                    </Text>
                    <Muted>A decision model answers fastest and says how sure it is.</Muted>
                    <Choices
                        title="The model that decides"
                        options={[
                            { value: '', label: "The judge's (default)" },
                            ...deciders(),
                            ...chatModels(),
                        ]}
                        value={text('model')}
                        placeholder="The judge's (default)"
                        onPick={(v) => set({ model: v || undefined })}
                    />
                </If>
                <If when={node()!.type === 'agent'}>
                    <Field
                        label="Instruction"
                        help={TEMPLATES}
                        values={valuesHere}
                        value={text('instruction')}
                        onChange={(v) => set({ instruction: v })}
                    />
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Agent
                    </Text>
                    <Choices
                        title="Which agent"
                        options={[
                            ...agentNames().map((n) => ({
                                value: n,
                                label: n === 'main' ? 'sedge' : n,
                            })),
                            {
                                value: NEW_AGENT,
                                label: 'New agent',
                                detail: 'Make one for this step',
                            },
                        ]}
                        value={text('agent') || 'main'}
                        onPick={(v) =>
                            v === NEW_AGENT
                                ? askNewAgent((name) => set({ agent: name }))
                                : set({ agent: v === 'main' ? undefined : v })
                        }
                    />
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Model
                    </Text>
                    <Choices
                        title="The model for this step"
                        options={[{ value: '', label: "The agent's (default)" }, ...chatModels()]}
                        value={text('model')}
                        placeholder="The agent's (default)"
                        onPick={(v) => set({ model: v || undefined })}
                    />
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Conversation
                    </Text>
                    <Choices
                        title="Which conversation"
                        options={['its own', "the workflow's", 'one per run']}
                        value={
                            text('thread') === 'own'
                                ? "the workflow's"
                                : text('thread') === 'each'
                                  ? 'one per run'
                                  : 'its own'
                        }
                        onPick={(v) =>
                            set({
                                thread:
                                    v === "the workflow's"
                                        ? 'own'
                                        : v === 'one per run'
                                          ? 'each'
                                          : undefined,
                            })
                        }
                    />
                </If>
                <If when={node()!.type === 'tool'}>
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        MCP server
                    </Text>
                    <Choices
                        title="Which MCP server"
                        placeholder="An MCP server sedge connects to"
                        options={[
                            ...(mcpServers() ?? []).map((m) => ({
                                value: m.name,
                                label: m.name,
                                detail: m.status,
                            })),
                            {
                                value: CONNECT,
                                label: 'Add an MCP server',
                                detail: 'Or sign in to one, in Connectors',
                            },
                        ]}
                        value={text('server')}
                        onPick={(v) =>
                            v === CONNECT ? addMcpServer() : set({ server: v, tool: '' })
                        }
                    />
                    <If
                        when={toolChoices().length > 0}
                        else={
                            <>
                                <Field
                                    label="Tool"
                                    value={text('tool')}
                                    onChange={(v) => set({ tool: v })}
                                />
                                <If when={toolsProblem()}>
                                    <Muted>{`Couldn't list its tools: ${toolsProblem()}`}</Muted>
                                </If>
                            </>
                        }
                    >
                        <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                            Tool
                        </Text>
                        <Choices
                            title="Which tool"
                            placeholder="One of the server's tools"
                            options={toolChoices()}
                            value={text('tool')}
                            onPick={(v) => set({ tool: v })}
                        />
                    </If>
                    <Field
                        label="Arguments"
                        help={`A JSON object. ${TEMPLATES}`}
                        values={valuesHere}
                        value={text('arguments')}
                        placeholder='{"repo": "owner/name"}'
                        onChange={optional('arguments')}
                    />
                </If>
                <If when={node()!.type === 'act'}>
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Channel or signal
                    </Text>
                    <Choices
                        title="Which does it"
                        placeholder="Slack, a mailbox, MQTT and others have actions"
                        options={[
                            ...actors(),
                            {
                                value: CONNECT,
                                label: 'Connect a channel',
                                detail: 'Slack posts in channels; a mailbox sends email',
                            },
                        ]}
                        value={text('connection')}
                        onPick={(v) =>
                            v === CONNECT
                                ? kindChooser.set('channel')
                                : set({ connection: v, action: '', input: undefined })
                        }
                    />
                    <If when={text('connection')}>
                        <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                            Does
                        </Text>
                        <Choices
                            title="What it does"
                            options={actionsOf().map((a) => ({
                                value: a.name,
                                label: a.name,
                                detail: a.description.split('. ')[0],
                            }))}
                            value={text('action')}
                            onPick={(v) => set({ action: v })}
                        />
                    </If>
                    <Each of={actionOf()?.fields ?? []} key={(f: FieldInfo) => f.name}>
                        {(f) => (
                            <Field
                                label={`${f().name}${f().optional ? ' (optional)' : ''}`}
                                help={f().description}
                                values={valuesHere}
                                value={fieldText(inputOf()[f().name])}
                                onChange={(v) => setInput(f().name, v)}
                            />
                        )}
                    </Each>
                    <If when={!actionOf()?.fields?.length && text('action')}>
                        <Field
                            label="Fields"
                            help={`A JSON object. ${TEMPLATES}`}
                            values={valuesHere}
                            value={text('input')}
                            onChange={optional('input')}
                        />
                    </If>
                </If>
                <If when={node()!.type === 'approve'}>
                    <Field
                        label="Question"
                        help={`Yes or no, on your channels or in the runs here. ${TEMPLATES}`}
                        values={valuesHere}
                        value={text('question')}
                        onChange={(v) => set({ question: v })}
                    />
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Answered by
                    </Text>
                    <Segmented
                        options={[
                            ['me', 'Me'],
                            ['model', 'A model'],
                        ]}
                        value={() =>
                            text('answeredBy') === 'model' ||
                            (text('answeredBy') !== 'me' && draft()!.automatic === true)
                                ? 'model'
                                : 'me'
                        }
                        onChange={(v) => set({ answeredBy: v })}
                    />
                    <If
                        when={
                            text('answeredBy') === 'model' ||
                            (text('answeredBy') !== 'me' && draft()!.automatic === true)
                        }
                    >
                        <Muted>
                            It answers as you would; when it isn't sure, the run asks you after all.
                        </Muted>
                        <Choices
                            title="The model that answers"
                            options={[
                                { value: '', label: "The judge's (default)" },
                                ...deciders(),
                                ...chatModels(),
                            ]}
                            value={text('model')}
                            placeholder="The judge's (default)"
                            onPick={(v) => set({ model: v || undefined })}
                        />
                    </If>
                </If>
                <If when={node()!.type === 'notify'}>
                    <Field
                        label="Message"
                        help={TEMPLATES}
                        values={valuesHere}
                        value={text('text')}
                        onChange={(v) => set({ text: v })}
                    />
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Channel
                    </Text>
                    <Choices
                        title="Where to tell you"
                        options={[
                            { value: '', label: 'Where sedge reaches you (default)' },
                            ...channels(),
                            {
                                value: CONNECT,
                                label: 'Connect a channel',
                                detail: 'Telegram, Slack, Discord and more',
                            },
                        ]}
                        value={text('channel')}
                        placeholder="Where sedge reaches you (default)"
                        onPick={(v) =>
                            v === CONNECT
                                ? kindChooser.set('channel')
                                : set({ channel: v || undefined })
                        }
                    />
                </If>
                <If when={node()!.type === 'wait'}>
                    <Field
                        label="For"
                        help="30s, 5m, 2h."
                        value={text('for')}
                        onChange={(v) => set({ for: v })}
                    />
                </If>
                <If when={node()!.type === 'repeat'}>
                    <Field
                        label="Times"
                        help="How many rounds at most, 1 to 100. Wire again back to the steps to repeat; done goes on after."
                        value={text('times')}
                        onChange={(v) => set({ times: Math.max(1, Math.min(100, Number(v) || 1)) })}
                    />
                    <Field
                        label="Pause between rounds"
                        help="30s, 5m, 2h: optional."
                        value={text('every')}
                        onChange={(v) => set({ every: v.trim() || undefined })}
                    />
                    <Field
                        label="Until"
                        help={
                            'Stops early when this holds, as an If: state.status == "ok". Optional.'
                        }
                        value={text('until')}
                        onChange={(v) => set({ until: v.trim() || undefined })}
                    />
                </If>
                <If when={node()!.type === 'throttle'}>
                    <Field
                        label="At most one per"
                        help="10m, 1h: the others stop here."
                        value={text('every')}
                        onChange={(v) => set({ every: v })}
                    />
                </If>
                <If when={node()!.type === 'app'}>
                    <Choices
                        title="Which app"
                        options={apps().map((a) => ({
                            value: a.name,
                            label: a.entry.title,
                            detail: a.entry.description ?? a.name,
                        }))}
                        value={text('app')}
                        placeholder="Pick an app"
                        onPick={(v) => set({ app: v })}
                    />
                    <If when={apps().length === 0}>
                        <Muted>
                            No apps yet: ask sedge for one ("a to-do board for these"), in Ask sedge
                            on the right or any chat.
                        </Muted>
                    </If>
                    <Segmented
                        options={[
                            ['add', 'Put in and go on'],
                            ['wait', 'Wait until done'],
                        ]}
                        value={() => (text('action') === 'wait' ? 'wait' : 'add')}
                        onChange={(v) =>
                            set(
                                v === 'wait'
                                    ? { action: 'wait' }
                                    : { action: 'add', agent: undefined },
                            )
                        }
                    />
                    <Field
                        label="Record"
                        help={`JSON: one record, or an array for several. Plain text is a record with that title. ${TEMPLATES}`}
                        values={valuesHere}
                        value={text('record')}
                        onChange={(v) => set({ record: v })}
                    />
                    <If when={text('action') === 'wait'}>
                        <Choices
                            title="Who works each record"
                            options={[
                                {
                                    value: '',
                                    label: 'Me, in the app',
                                    detail: 'Each is done when you mark it done',
                                },
                                {
                                    value: 'main',
                                    label: 'sedge',
                                    detail: 'Each goes to sedge; its answer marks it done',
                                },
                                ...agents()
                                    .filter((a) => a.name !== 'main')
                                    .map((a) => ({
                                        value: a.name,
                                        label: a.name,
                                        detail: a.purpose ?? '',
                                    })),
                            ]}
                            value={text('agent')}
                            placeholder="Me, in the app"
                            onPick={(v) => set({ agent: v || undefined })}
                        />
                        <Muted>
                            The run waits until every record's status is done; their records are
                            this step's output.
                        </Muted>
                    </If>
                </If>
                <If when={node()!.type === 'remember'}>
                    <Field
                        label="Named value"
                        help="state.<name> in conditions."
                        value={text('name')}
                        onChange={(v) => set({ name: v })}
                    />
                    <Field
                        label="Value"
                        help={TEMPLATES}
                        values={valuesHere}
                        value={text('value')}
                        onChange={(v) => set({ value: v })}
                    />
                </If>
                <View style={{ gap: z(4) }}>
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                        Goes on to
                    </Text>
                    <If
                        when={wires().length > 0}
                        else={<Muted>Nothing yet: drag from an output's dot to a step.</Muted>}
                    >
                        <Each
                            of={wires()}
                            key={(e: { out?: string; to: string }) => `${e.out ?? 'next'}>${e.to}`}
                        >
                            {(e) => (
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                    }}
                                >
                                    <Text style={{ flex: 1, fontSize: T.meta, color: C().fg2 }}>
                                        {`${e().out ?? 'next'} → ${e().to}`}
                                    </Text>
                                    <Button
                                        label="Unwire"
                                        onPress={() =>
                                            change({
                                                ...draft()!,
                                                edges: draft()!.edges.filter((x) => x !== e()),
                                            })
                                        }
                                    />
                                </View>
                            )}
                        </Each>
                    </If>
                </View>
                <Button
                    label="Remove step"
                    tone="danger"
                    onPress={() => (change(withoutNode(draft()!, props.id)), selected.set(null))}
                />
            </View>
        </If>
    );
}

// ── Runs ───────────────────────────────────────────────────────────────────────────────────────

function Runs() {
    const timer = setInterval(() => void loadRuns(), 3000);
    cleanup(() => clearInterval(timer));
    const answer = async (run: string, yes: boolean) => {
        try {
            await daemon.call('AnswerWorkflow', { run, yes });
            setTimeout(() => void loadRuns(), 500);
        } catch (e) {
            problem.set(failure(e));
        }
    };
    return (
        <View style={{ gap: S.md }}>
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>Runs</Text>
            <If
                when={runs().length > 0}
                else={<Muted>No runs yet. Run now starts one by hand.</Muted>}
            >
                <Each of={runs()} key={(r: Run) => r.id}>
                    {(r) => (
                        <View
                            onPress={() => litRun.set(litRun() === r().id ? null : r().id)}
                            style={{
                                gap: z(4),
                                padding: S.sm,
                                borderRadius: R.sm,
                                borderWidth: 1,
                                borderColor: litRun() === r().id ? SEDGE : C().border,
                            }}
                        >
                            <Text style={{ fontSize: T.meta, color: C().fg }}>
                                {`${new Date(r().at).toLocaleTimeString()} · ${r().status}${r().error ? `: ${r().error}` : ''}`}
                            </Text>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg3,
                                    numberOfLines: 2,
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {`${r().event.source}: ${r().event.text}`}
                            </Text>
                            <If when={litRun() === r().id}>
                                <Each
                                    of={r().steps}
                                    key={(s: Run['steps'][number]) => `${s.node}@${s.at}`}
                                >
                                    {(s) => (
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: stepColor(s().outcome),
                                            }}
                                        >
                                            {`${s().node}: ${s().outcome}`}
                                        </Text>
                                    )}
                                </Each>
                            </If>
                            <If when={r().question}>
                                <Text style={{ fontSize: T.meta, color: C().fg }}>
                                    {r().question!}
                                </Text>
                                <View style={{ flexDirection: 'row', gap: S.sm }}>
                                    <Button
                                        label="Yes"
                                        tone="primary"
                                        onPress={() => void answer(r().id, true)}
                                    />
                                    <Button label="No" onPress={() => void answer(r().id, false)} />
                                </View>
                            </If>
                        </View>
                    )}
                </Each>
            </If>
        </View>
    );
}

// ── Adding ─────────────────────────────────────────────────────────────────────────────────────

/** Where an exported workflow goes: your Downloads folder. */
const downloads = () => `${Paths.home() ?? ''}/Downloads`;

/** Writes the open workflow to `<name>.sflow` in Downloads, and says where. */
async function exportOpen() {
    const name = open();
    const workflow = draft();
    if (!name || !workflow) return;
    const path = `${downloads()}/${name}${SFLOW_EXTENSION}`;
    try {
        await fs.writeFile(
            path,
            toSflow(name, placed(workflow), `sedge ${status()?.info.version ?? ''}`.trim()),
        );
        problem.set('');
        shared.set(`Saved ${path}. Send it to anyone with sedge; they open it with More › Import.`);
    } catch (e) {
        problem.set(`Couldn't save ${path}: ${failure(e)}`);
    }
}

/** Opens a .sflow file on the canvas, not saved yet: Save adds it, after it's checked. */
export async function importSflow(path: string) {
    try {
        const read = fromSflow(await fs.readFile(path, 'utf8'));
        if ('problem' in read) return problem.set(`${path}: ${read.problem}`);
        let name = read.name;
        for (let n = 2; list()?.some((w) => w.name === name); n++) name = `${read.name}-${n}`;
        openWorkflow(name, read.workflow);
        shared.set(
            `Opened ${path} as "${name}". Check what it does before you save it: its tools and agents run as you.`,
        );
    } catch (e) {
        problem.set(`Couldn't read ${path}: ${failure(e)}`);
    }
}

const shareMenu = (): MenuItem[] => [
    {
        label: `Export as ${SFLOW_EXTENSION}`,
        disabled: !draft(),
        onSelect: () => void exportOpen(),
    },
    {
        label: 'Import a .sflow file',
        onSelect: () =>
            void chooseFile(downloads(), 'Open a .sflow workflow').then(
                (path) => path && void importSflow(path),
            ),
    },
];

/** Add step…: every kind, from the shared chooser, placed where you're looking. */
const chooseStep = (at?: Point, then?: (id: string) => void) =>
    chooseOption(
        'Add a step',
        // A wire can't go into a Start: dropped from an output, there's none to choose.
        (Object.keys(NODE_WORDS) as NodeType[])
            .filter((t) => !then || t !== 'start')
            .map((t) => ({
                value: t,
                label: NODE_WORDS[t].name,
                detail: NODE_WORDS[t].does,
            })),
        null,
        (t) => {
            const n = Object.keys(draft()!.nodes).length;
            const id = addStep(
                t as NodeType,
                at ?? { x: -pan().x + 80 + (n % 4) * 40, y: -pan().y + 80 + (n % 4) * 30 },
            );
            then?.(id);
        },
    );

type Template = {
    name: string;
    summary: string;
    origin: string;
    fields: Array<{ name: string; description: string; optional: boolean }>;
};

function NewWorkflow() {
    const name = signal('');
    const from = signal<string | null>(null);
    /** A package's workflow to start from (defineWorkflow), and the answers to what it asks. */
    const templates = signal<Template[]>([]);
    const template = signal<Template | null>(null);
    const answers = signal<Record<string, string>>({});
    const problem = signal('');
    void daemon.call<Template[]>('WorkflowTemplates').then(
        (found) => templates.set(found),
        () => undefined,
    );
    const build = async () => {
        const t = template()!;
        try {
            const settings = Object.fromEntries(
                Object.entries(answers())
                    .filter(([, v]) => v.trim() !== '')
                    .map(([k, v]) => [k, /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v]),
            );
            const built = await daemon.call<{ workflow: Workflow; problems: string[] }>(
                'BuildWorkflow',
                { template: t.name, settings },
            );
            // Open, not saved: Save checks it and adds it.
            openWorkflow(clean(), built.workflow);
            creating.set(false);
        } catch (e) {
            problem.set(failure(e));
        }
    };
    const clean = () =>
        name()
            .trim()
            .toLowerCase()
            .replace(/[\s_]+/g, '-')
            .replace(/[^a-z0-9-]/g, '');
    const taken = () => !!list()?.some((w) => w.name === clean());
    const create = () => {
        const n = clean();
        const start: WorkflowNode = from()
            ? { type: 'start', signal: from()!, x: 40, y: 80 }
            : { type: 'start', every: '1h', x: 40, y: 80 };
        openWorkflow(n, {
            nodes: {
                start,
                agent: {
                    type: 'agent',
                    instruction: 'Look into it and tell me what matters: {{event.text}}',
                    x: 340,
                    y: 80,
                },
            },
            edges: [{ from: 'start', to: 'agent' }],
        });
        creating.set(false);
    };
    return (
        <Popup
            label="New workflow"
            onClose={() => creating.set(false)}
            width={460}
            top={110}
            backdropCloses={false}
            style={{ padding: S.xl, gap: S.md }}
        >
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                New workflow
            </Text>
            <Muted>What happens to an event, step by step: you draw it, sedge runs it.</Muted>
            <Field
                label="Name"
                value={name()}
                placeholder="ci-triage, inbox-sort"
                onChange={(v) => name.set(v)}
            />
            <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>Starts from</Text>
            <Choices
                title="What starts it"
                options={[
                    'a schedule',
                    ...connections()
                        .filter((c) => c.type === 'signal')
                        .map((c) => c.name),
                ]}
                value={from() ?? 'a schedule'}
                onPick={(v) => from.set(v === 'a schedule' ? null : v)}
            />
            <If when={templates().length > 0}>
                <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
                    Or one from a package
                </Text>
                <Choices
                    title="A workflow from your packages"
                    options={[
                        { value: '', label: 'None: draw it yourself' },
                        ...templates().map((t) => ({
                            value: t.name,
                            label: t.name,
                            detail: `${t.summary} · ${t.origin}`,
                        })),
                    ]}
                    value={template()?.name ?? ''}
                    onPick={(v) => (
                        template.set(templates().find((t) => t.name === v) ?? null),
                        answers.set({})
                    )}
                />
                <If when={template()}>
                    <Muted>{template()!.summary}</Muted>
                    <Each of={template()!.fields} key={(f: Template['fields'][number]) => f.name}>
                        {(f) => (
                            <Field
                                label={`${f().name}${f().optional ? ' (optional)' : ''}`}
                                help={f().description}
                                value={answers()[f().name] ?? ''}
                                onChange={(v) => answers.set({ ...answers(), [f().name]: v })}
                            />
                        )}
                    </Each>
                </If>
            </If>
            <If when={taken()}>
                <Text style={{ fontSize: T.meta, color: DANGER }}>
                    There's already a workflow by that name.
                </Text>
            </If>
            <If when={problem()}>
                <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                    {problem()}
                </Text>
            </If>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
                <Button
                    label="Create"
                    tone="primary"
                    disabled={!/^[a-z][a-z0-9-]*$/.test(clean()) || taken()}
                    onPress={() => (template() ? void build() : create())}
                />
                <Button label="Cancel" onPress={() => creating.set(false)} />
            </View>
        </Popup>
    );
}

// ── The page ───────────────────────────────────────────────────────────────────────────────────

/** Back to every workflow. */
const closeOpen = () => (open.set(null), draft.set(null), dirty.set(false));
/** The workflow open on the page, if one is (its tab is named after it). */
export const openWorkflowName = () => open();
/** The Workflows page: all of them, or (pressed again while there) back to all from the one open. */
export function showWorkflows() {
    if (screen() === 'workflows') closeOpen();
    else screen.set('workflows');
}

/** New workflow: from scratch, or one of the starters, whose prompt goes in a new chat. */
export const newWorkflowItems = (): MenuItem[] => [
    {
        label: 'From scratch',
        onSelect: () => (screen.set('workflows'), closeOpen(), creating.set(true)),
    },
    { type: 'separator' },
    ...WORKFLOW_STARTERS.map((starter) => ({
        label: starter.title,
        detail: starter.detail,
        onSelect: () => startChat(starter.prompt),
    })),
];
const newWorkflowMenu = () => void Menu.popup(newWorkflowItems());

/** Every workflow as a tile: pinned first, then the rest, newest last; a search narrows them. */
function Overview(props: { query: () => string }) {
    const q = () => props.query().trim().toLowerCase();
    const fits = (w: Info) =>
        !q() ||
        [w.name, w.workflow.title, w.workflow.description].some((t) =>
            t?.toLowerCase().includes(q()),
        );
    const all = () =>
        pinnedFirst(list() ?? [], (w) => w.name, pinsOf('workflows')).filter(
            (w) => fits(w) && !isArchived('workflows', w.name),
        );
    const pinned = () => all().filter((w) => isPinned('workflows', w.name));
    const rest = () => all().filter((w) => !isPinned('workflows', w.name));
    const tile = (w: () => Info) => (
        <Tile
            label={w().workflow.title ?? w().name}
            detail={w().workflow.description}
            icon={emojiOf(w().workflow.icon)}
            glyph="workflow"
            color={w().workflow.color}
            pinned={isPinned('workflows', w().name)}
            sub={
                w().problems.length
                    ? 'Needs fixing'
                    : w().waitingForYou
                      ? `${w().waitingForYou} waiting for you`
                      : w().workflow.enabled === false
                        ? 'Off'
                        : w().lastRun
                          ? `${w().lastRun!.status} · ${new Date(w().lastRun!.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                          : 'No runs yet'
            }
            subColor={w().problems.length ? DANGER : w().waitingForYou ? '#d29922' : undefined}
            onPress={() => openWorkflow(w().name)}
            menu={() => workflowMenu(w().name)}
        />
    );
    const row = (title: string, of: () => Info[]) => (
        <If when={of().length}>
            <View style={{ gap: S.xs }}>
                <If when={title}>
                    <Text
                        style={{
                            fontSize: T.meta,
                            fontWeight: '600',
                            color: C().fg3,
                            marginLeft: S.sm,
                        }}
                    >
                        {title}
                    </Text>
                </If>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.xs }}>
                    <Each of={of()} key={(w: Info) => w.name}>
                        {(w) => tile(w)}
                    </Each>
                </View>
            </View>
        </If>
    );
    return (
        <ScrollBox style={{ flex: 1 }}>
            <View
                style={{
                    padding: S.xl,
                    gap: S.lg,
                    width: '100%',
                    maxWidth: z(1180),
                    alignSelf: 'center',
                }}
            >
                {row('Pinned', pinned)}
                {row(pinned().length ? 'Workflows' : '', rest)}
                <If when={list() && !all().length && !q()}>
                    <View style={{ gap: S.sm, alignItems: 'flex-start' }}>
                        <Text style={{ fontSize: z(21), fontWeight: '600', color: C().fg }}>
                            Automate a routine
                        </Text>
                        <Text style={{ fontSize: T.body, color: C().fg2 }}>
                            Start from an idea to adapt it in chat, or draw the steps on a blank
                            canvas.
                        </Text>
                        <Button
                            label="Open a blank canvas"
                            icon="plus"
                            onPress={() => creating.set(true)}
                        />
                    </View>
                </If>
                <If
                    when={
                        list() &&
                        q() &&
                        !all().length &&
                        !WORKFLOW_STARTERS.some((s) =>
                            [s.title, s.detail, 'Workflow ideas'].some((t) =>
                                t.toLowerCase().includes(q()),
                            ),
                        )
                    }
                >
                    <Muted>No workflows or ideas match. Try a different search.</Muted>
                </If>
                <StarterGallery
                    title="Workflow ideas"
                    starters={WORKFLOW_STARTERS}
                    query={props.query()}
                    choose={(s) => startChat(s.prompt)}
                    limit={6}
                />
            </View>
        </ScrollBox>
    );
}

export function Workflows() {
    void loadWorkflows();
    const query = signal('');
    effect(() => {
        // One opened before the list came opens once it has.
        const waiting = open() && !draft() ? list()?.find((w) => w.name === open()) : undefined;
        if (waiting) (draft.set(waiting.workflow), void loadRuns());
    });
    return (
        <View
            style={{ flex: 1 }}
            onFileDrop={(e) => {
                const file = e.uris
                    .map((u) => decodeURIComponent(u.replace(/^file:\/\//, '')))
                    .find((u) => u.endsWith(SFLOW_EXTENSION));
                if (file) void importSflow(file);
            }}
        >
            <If
                when={open()}
                else={
                    <Header
                        title="Workflows"
                        summary="Run a series of steps on a schedule or when something changes."
                    >
                        <Input
                            value={query()}
                            onChange={({ value }) => query.set(value)}
                            placeholder="Search workflows and ideas"
                            style={{
                                fontSize: T.ui,
                                paddingHorizontal: S.sm + 2,
                                height: z(32),
                                width: z(220),
                                flexShrink: 1,
                                borderWidth: 1,
                                borderColor: C().border,
                                borderRadius: R.sm,
                                backgroundColor: C().sunken,
                                color: C().fg,
                                placeholderColor: C().fg3,
                            }}
                        />
                        <Button
                            label="New"
                            icon="plus"
                            menu
                            tone="primary"
                            onPress={newWorkflowMenu}
                        />
                    </Header>
                }
            >
                <Header
                    back={{ label: 'All workflows', onPress: closeOpen }}
                    title={draft()?.title ?? open()!}
                    summary={draft()?.description}
                    onSummary={(description) =>
                        void updateWorkflow(open()!, { description }).catch((e) =>
                            showToast(failure(e)),
                        )
                    }
                    glyph={emojiOf(draft()?.icon)}
                    glyphColor={draft()?.color}
                    icon="workflow"
                    onGlyph={() => chooseLook('workflow', open()!)}
                    onRename={(title) =>
                        void updateWorkflow(open()!, { title }).catch((e) => showToast(failure(e)))
                    }
                >
                    <IconButton
                        name="more"
                        label="More"
                        onPress={() => void Menu.popup(workflowMenu(open()!))}
                    />
                </Header>
            </If>
            <If when={!open()}>
                <Overview query={query} />
            </If>
            <View style={{ flex: 1, flexDirection: 'row', display: open() ? 'flex' : 'none' }}>
                {/* The canvas. */}
                <If
                    when={draft()}
                    else={
                        <View
                            style={{
                                flex: 1,
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: S.md,
                            }}
                        >
                            <Muted>
                                No workflow open. New workflow… draws one; Signals' Open as workflow
                                starts from a signal.
                            </Muted>
                        </View>
                    }
                >
                    <WorkflowEditor />
                </If>
            </View>
            <If when={creating()}>
                <NewWorkflow />
            </If>
            <If when={testing()}>
                <TestRunSheet />
            </If>
        </View>
    );
}

function SaveWorkflowButtons() {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <If when={dirty() && workflowOf(open()!)}>
                <Button label="Revert" onPress={() => openWorkflow(open()!)} />
            </If>
            <Button
                label={saving() ? 'Saving…' : 'Save'}
                tone="primary"
                disabled={!dirty() || saving()}
                onPress={() => void save()}
            />
        </View>
    );
}

/** At smaller sizes, give both the graph and its settings the available width.
 * Keep both mounted so switching back preserves pan, zoom and unsent chat text. */
export function WorkflowEditor() {
    const width = signal(0);
    const compact = () => width() > 0 && width() < z(800);
    const info = () => list()?.find((w) => w.name === open());
    const enabled = () => draft()?.enabled !== false;

    return (
        <View style={{ flex: 1, minWidth: 0 }} onLayout={(e) => width.set(e.bounds.size.width)}>
            <If when={compact()}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: S.sm,
                        padding: S.sm,
                        borderBottomWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Segmented
                        options={[
                            ['canvas', 'Canvas'],
                            ['step', 'Step'],
                            ['runs', 'Runs'],
                            ['chat', 'Ask sedge'],
                        ]}
                        value={() => (showingPanel() ? pane() : 'canvas')}
                        onChange={showWorkflowPane}
                    />

                    <View style={{ flex: 1 }} />
                    <If when={dirty() && width() >= z(500)}>
                        <Text style={{ fontSize: T.meta, color: '#d29922' }}>Not saved</Text>
                    </If>
                    <SaveWorkflowButtons />
                </View>
            </If>
            <If when={problem() || info()?.problems.length}>
                <View
                    style={{
                        paddingHorizontal: S.md,
                        paddingVertical: z(6),
                        backgroundColor: DANGER_DIM,
                    }}
                >
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: DANGER,
                            userSelect: 'text',
                        }}
                    >
                        {problem() || info()!.problems.join(' ')}
                    </Text>
                </View>
            </If>
            <If when={shared()}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        paddingHorizontal: S.md,
                        paddingVertical: z(6),
                        backgroundColor: C().raised,
                    }}
                >
                    <Text
                        style={{
                            flex: 1,
                            fontSize: T.meta,
                            color: C().fg,
                            userSelect: 'text',
                        }}
                    >
                        {shared()}
                    </Text>
                    <Button label="OK" onPress={() => shared.set('')} />
                </View>
            </If>
            <If when={theirs()}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        paddingHorizontal: S.md,
                        paddingVertical: z(6),
                        backgroundColor: 'rgba(210,153,34,0.14)',
                    }}
                >
                    <Text style={{ flex: 1, fontSize: T.meta, color: C().fg }}>
                        sedge saved its version of this workflow; your changes aren't in it.
                    </Text>
                    <Button
                        label="Take sedge's"
                        onPress={() => (draft.set(theirs()), dirty.set(false), theirs.set(null))}
                    />
                    <Button label="Keep mine" onPress={() => theirs.set(null)} />
                </View>
            </If>
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <View
                    style={{
                        flex: 1,
                        minWidth: 0,
                        flexDirection: 'column',
                        display: compact() && showingPanel() ? 'none' : 'flex',
                    }}
                >
                    <View
                        style={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: S.sm,
                            paddingHorizontal: S.md,
                            paddingVertical: S.sm,
                            borderBottomWidth: 1,
                            borderColor: C().border,
                        }}
                    >
                        <If when={dirty() && !compact()}>
                            <Text style={{ fontSize: T.meta, color: '#d29922' }}>Not saved</Text>
                        </If>
                        <If when={!compact()}>
                            <View style={{ flex: 1 }} />
                        </If>
                        <View
                            testID="workflow-automatic"
                            style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}
                        >
                            <Text
                                style={{ fontSize: T.meta, color: C().fg2 }}
                                tooltip="A model answers every Ask me for you; when it isn't sure, the run asks you after all."
                            >
                                Fully automatic
                            </Text>
                            <Switch
                                on={() => draft()?.automatic === true}
                                onChange={(on) =>
                                    change({ ...draft()!, automatic: on ? true : undefined })
                                }
                            />
                        </View>
                        <View
                            testID="workflow-on"
                            style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}
                        >
                            <Text style={{ fontSize: T.meta, color: C().fg2 }}>On</Text>
                            <Switch
                                on={enabled}
                                onChange={(on) =>
                                    change({ ...draft()!, enabled: on ? undefined : false })
                                }
                            />
                        </View>
                        <If when={compact()}>
                            <View style={{ flex: 1 }} />
                        </If>
                        <Button label="Add step" icon="plus" onPress={() => chooseStep()} />
                        <Button
                            label="Test run"
                            disabled={dirty() || !info()}
                            tooltip={dirty() ? 'Save it first' : undefined}
                            onPress={startTest}
                        />
                        <Button
                            label="Run now"
                            disabled={dirty() || !info()}
                            onPress={() => void runNow()}
                        />
                        <If when={!compact()}>
                            <SaveWorkflowButtons />
                        </If>
                    </View>
                    <Board />
                </View>
                {/* The selected step, the runs, or sedge to ask. */}
                <SidePanel
                    id="workflows"
                    width={320}
                    full={compact()}
                    hidden={compact() && !showingPanel()}
                    maxWidth={Math.max(z(320), width() - z(480))}
                >
                    <If when={!compact()}>
                        <View
                            style={{ padding: S.sm, borderBottomWidth: 1, borderColor: C().border }}
                        >
                            <Segmented
                                options={[
                                    ['step', 'Step'],
                                    ['runs', 'Runs'],
                                    ['chat', 'Ask sedge'],
                                ]}
                                value={pane}
                                onChange={showWorkflowPane}
                            />
                        </View>
                    </If>
                    <If when={pane() === 'chat'}>
                        <WorkflowChat
                            name={open}
                            workflow={draft}
                            dirty={dirty}
                            onSettled={() => void takeSedgesVersion()}
                        />
                    </If>
                    <If when={pane() !== 'chat'}>
                        <Scrolling>
                            <If
                                when={pane() === 'step' && selected()}
                                else={
                                    <If
                                        when={pane() === 'runs'}
                                        else={<Muted>Select a step to change it.</Muted>}
                                    >
                                        <Runs />
                                    </If>
                                }
                            >
                                <Inspector id={selected()!} />
                            </If>
                        </Scrolling>
                    </If>
                </SidePanel>
            </View>
        </View>
    );
}

function Scrolling(props: { children: any }) {
    return (
        <ScrollBox>
            <View style={{ padding: S.lg }}>{props.children}</View>
        </ScrollBox>
    );
}
