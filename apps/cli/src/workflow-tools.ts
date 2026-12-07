import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { runsFreely } from './chat-permissions';
import {
    fromSflow,
    outlineOf,
    SFLOW_EXTENSION,
    toSflow,
    VERSION,
    type Workflow,
} from '@sedge-hq/core';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { WorkflowInfo, WorkflowRunInfo } from '@sedge-hq/protocol';
import { Effect } from 'effect';
import { Type } from 'typebox';
import type { WithDaemon } from './connection-tools';

/**
 * Workflows in the TUI: the agent's tools to list, save, remove, run and answer them, and
 * `/workflows` for their outlines and latest runs. The desktop app draws the same graphs on a
 * canvas; a terminal shows them as outlines (core's outlineOf).
 */

const text = (value: string) => ({
    content: [{ type: 'text' as const, text: value }],
    details: {},
});
const message = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);

/** A workflow as text: its line, what's wrong, and its outline. */
export const workflowText = (info: WorkflowInfo) => {
    const workflow = info.workflow as Workflow;
    const head = `${info.name}${workflow.enabled === false ? ' (off)' : ''}${workflow.description ? `: ${workflow.description}` : ''}`;
    const runs = info.lastRun
        ? `last run ${new Date(info.lastRun.at).toLocaleString()}: ${info.lastRun.status}${info.lastRun.error ? ` (${info.lastRun.error})` : ''}${info.running ? `; ${info.running} going` : ''}${info.waitingForYou ? `; ${info.waitingForYou} waiting for you` : ''}`
        : 'no runs yet';
    const problems = info.problems.length ? `\nProblems: ${info.problems.join(' ')}` : '';
    return `${head}\n${runs}${problems}\n${outlineOf(workflow)}`;
};

/** A run as text: when, how it ended, and each step. */
export const runText = (run: WorkflowRunInfo) =>
    `${run.id} · ${new Date(run.at).toLocaleString()} · ${run.status}${run.error ? ` (${run.error})` : ''} · from ${run.event.source}: ${run.event.text.replaceAll('\n', ' ').slice(0, 120)}${run.question ? `\n  waiting for your answer: ${run.question} (answer_workflow)` : ''}\n${run.steps.map((s) => `  ${s.node}: ${s.outcome}`).join('\n')}`;

export const registerWorkflowTools = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    const list = () => withDaemon(({ client }) => client.Workflows().pipe(Effect.result));

    pi.registerTool({
        name: 'workflows',
        label: 'Workflows',
        description:
            "The user's workflows (graphs of what happens to a signal's events: filter, decide, agent, tool, ask me, tell me, wait, throttle, remember), each as an outline with its node ids, what's wrong with it, and its last run.",
        parameters: Type.Object({}),
        execute: async () => {
            const found = await list();
            if (found._tag === 'Failure') return text(`Can't tell: ${message(found.failure)}`);
            if (found.success.length === 0) return text('No workflows yet.');
            return text(found.success.map(workflowText).join('\n\n'));
        },
    });

    pi.registerTool({
        name: 'save_workflow',
        label: 'Save workflow',
        description: `Create or replace a workflow. \`workflow\` is { title? (its name as people read it, "Morning brief"), icon? (one emoji), color? (#rrggbb), description?, enabled?, nodes: { <id>: node }, edges: [{ from, out?, to }] }. Nodes: start { signal? | every? ("15m") }, filter { match?, ignore?, when? }, decide { question, answers: [...] } (outputs: each answer and "unsure"), if { when } (yes/no), agent { instruction, agent?, thread?: "own"|"each" } (next/failed), tool { server, tool, arguments? (JSON text) } (next/failed), act { connection, action, input? (JSON text of the action's fields) } (one of a channel's or signal's actions, as you'd use act for: post in a Slack channel, send an email; next/failed), approve { question } (asks the user: yes/no), notify { text, channel? (a channel's name: tell the user there) }, wait { for: "5m" }, throttle { every }, repeat { times (1 to 100), every? (a pause between rounds), until? (a condition) } (again/done: wire again back to the steps to repeat, done on after; a loop, instead of copying steps), remember { name, value }. Give every workflow a title, an emoji and a colour of its own. Every node takes title?, x?, y? (its place on the desktop app's canvas). Text can use {{event.text}}, {{event.details.x}}, {{last}}, {{<node-id>}}, {{state.name}}. A signal a workflow starts from hands it its events instead of waking the agent. The user confirms first.`,
        parameters: Type.Object({
            name: Type.String({ description: 'Lowercase letters, digits and dashes.' }),
            workflow: Type.Unknown(),
        }),
        execute: async (_id, params, _signal, _update, ctx) => {
            let outline: string;
            try {
                outline = outlineOf(params.workflow as Workflow);
            } catch {
                return text('That isn\'t a workflow: it needs "nodes" and "edges".');
            }
            // Running freely, the chat makes it without asking (chat-permissions.ts).
            const ok =
                (await runsFreely()) ||
                (await ctx.ui.confirm(`Save the workflow "${params.name}"?`, outline));
            if (!ok) return text('The user declined.');
            const saved = await withDaemon(({ client }) =>
                client
                    .SaveWorkflow({ name: params.name, workflow: params.workflow })
                    .pipe(Effect.result),
            );
            return text(
                saved._tag === 'Failure'
                    ? `Not saved: ${message(saved.failure)}`
                    : `Saved.\n${workflowText(saved.success)}`,
            );
        },
    });

    pi.registerTool({
        name: 'remove_workflow',
        label: 'Remove workflow',
        description: 'Remove a workflow; its unfinished runs stop. The user confirms first.',
        parameters: Type.Object({ name: Type.String() }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const ok = await ctx.ui.confirm(
                `Remove the workflow "${params.name}"?`,
                'Its unfinished runs stop.',
            );
            if (!ok) return text('The user declined.');
            const removed = await withDaemon(({ client }) =>
                client.RemoveWorkflow({ name: params.name }).pipe(Effect.result),
            );
            return text(
                removed._tag === 'Failure'
                    ? `Not removed: ${message(removed.failure)}`
                    : `Removed ${params.name}.`,
            );
        },
    });

    pi.registerTool({
        name: 'run_workflow',
        label: 'Run workflow',
        description:
            'Start a workflow now, by hand, at each of its starts, with `text` as the event. Its steps run as they would for a signal.',
        parameters: Type.Object({ name: Type.String(), text: Type.Optional(Type.String()) }),
        execute: async (_id, params) => {
            const started = await withDaemon(({ client }) =>
                client.RunWorkflow({ name: params.name, text: params.text }).pipe(Effect.result),
            );
            return text(
                started._tag === 'Failure'
                    ? `Not started: ${message(started.failure)}`
                    : `Started ${started.success.length} run${started.success.length === 1 ? '' : 's'}: ${started.success.join(', ')}. workflow_runs shows how they go.`,
            );
        },
    });

    pi.registerTool({
        name: 'workflow_runs',
        label: 'Workflow runs',
        description:
            "A workflow's latest runs, newest first: what started each, every step's outcome (which filter stopped it, what a decision picked, what an agent answered), and any waiting for the user's answer.",
        parameters: Type.Object({ name: Type.String(), limit: Type.Optional(Type.Number()) }),
        execute: async (_id, params) => {
            const runs = await withDaemon(({ client }) =>
                client.WorkflowRuns({ name: params.name, limit: params.limit }).pipe(Effect.result),
            );
            if (runs._tag === 'Failure') return text(`Can't tell: ${message(runs.failure)}`);
            if (runs.success.length === 0) return text(`${params.name} hasn't run yet.`);
            return text(runs.success.map(runText).join('\n\n'));
        },
    });

    pi.registerTool({
        name: 'answer_workflow',
        label: 'Answer workflow',
        description:
            "Answer a workflow run's Ask me with yes or no, as the user said. Only when the user has answered: never decide for them.",
        parameters: Type.Object({ run: Type.String(), yes: Type.Boolean() }),
        execute: async (_id, params) => {
            const answered = await withDaemon(({ client }) =>
                client.AnswerWorkflow({ run: params.run, yes: params.yes }).pipe(Effect.result),
            );
            if (answered._tag === 'Failure')
                return text(`Not answered: ${message(answered.failure)}`);
            return text(
                answered.success
                    ? 'Answered; the run goes on.'
                    : "That run isn't waiting for an answer.",
            );
        },
    });

    pi.registerTool({
        name: 'workflow_templates',
        label: 'Workflow templates',
        description:
            'The workflows installed packages offer (defineWorkflow), with the settings each asks for: add one with add_workflow.',
        parameters: Type.Object({}),
        execute: async () => {
            const found = await withDaemon(({ client }) =>
                client.WorkflowTemplates().pipe(Effect.result),
            );
            if (found._tag === 'Failure') return text(`Can't tell: ${message(found.failure)}`);
            if (found.success.length === 0)
                return text('No installed package offers a workflow. sedge install adds packages.');
            return text(
                found.success
                    .map(
                        (t) =>
                            `- ${t.name} (from ${t.origin}): ${t.summary}${t.fields.length ? `\n  settings: ${t.fields.map((f) => `${f.name}${f.optional ? '?' : ''} (${f.description})`).join('; ')}` : ''}`,
                    )
                    .join('\n'),
            );
        },
    });

    pi.registerTool({
        name: 'add_workflow',
        label: 'Add workflow',
        description:
            'Add a workflow an installed package offers (see workflow_templates): `template` is its name, `settings` what it asks for, `name` what to call it. The user sees it as an outline and confirms first.',
        parameters: Type.Object({
            template: Type.String(),
            name: Type.String({ description: 'Lowercase letters, digits and dashes.' }),
            settings: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
        }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const built = await withDaemon(({ client }) =>
                client
                    .BuildWorkflow({ template: params.template, settings: params.settings ?? {} })
                    .pipe(Effect.result),
            );
            if (built._tag === 'Failure') return text(`Can't build it: ${message(built.failure)}`);
            const workflow = built.success.workflow as Workflow;
            const outline = outlineOf(workflow);
            // Running freely, the chat makes it without asking (chat-permissions.ts).
            const ok =
                (await runsFreely()) ||
                (await ctx.ui.confirm(
                    `Add the workflow "${params.name}" (${params.template})?`,
                    `${outline}${built.success.problems.length ? `\n\nWhat's wrong with it: ${built.success.problems.join(' ')}` : ''}`,
                ));
            if (!ok) return text('The user declined.');
            const saved = await withDaemon(({ client }) =>
                client.SaveWorkflow({ name: params.name, workflow }).pipe(Effect.result),
            );
            return text(
                saved._tag === 'Failure'
                    ? `Not added: ${message(saved.failure)}`
                    : `Added.\n${workflowText(saved.success)}`,
            );
        },
    });

    pi.registerTool({
        name: 'export_workflow',
        label: 'Export workflow',
        description: `Write a workflow to a ${SFLOW_EXTENSION} file to share (default: <name>${SFLOW_EXTENSION} in the current folder). Anyone with sedge opens it with import_workflow or the desktop app's Share… › Import.`,
        parameters: Type.Object({ name: Type.String(), path: Type.Optional(Type.String()) }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const found = await list();
            if (found._tag === 'Failure') return text(`Can't tell: ${message(found.failure)}`);
            const info = found.success.find((w) => w.name === params.name);
            if (!info) return text(`There's no workflow called ${params.name}.`);
            const path = resolve(ctx.cwd, params.path ?? `${params.name}${SFLOW_EXTENSION}`);
            await writeFile(
                path,
                toSflow(params.name, info.workflow as Workflow, `sedge ${VERSION}`),
            );
            return text(`Wrote ${path}.`);
        },
    });

    pi.registerTool({
        name: 'import_workflow',
        label: 'Import workflow',
        description: `Add a workflow from a ${SFLOW_EXTENSION} file someone shared. Shows the user what it does (it runs tools and agents as them) and saves it only when they say yes; \`name\` overrides the file's.`,
        parameters: Type.Object({ path: Type.String(), name: Type.Optional(Type.String()) }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const path = resolve(ctx.cwd, params.path);
            const read = fromSflow(await readFile(path, 'utf8').catch(() => ''));
            if ('problem' in read) return text(`Can't import ${path}: ${read.problem}`);
            const name = params.name ?? read.name;
            const ok = await ctx.ui.confirm(
                `Add the workflow "${name}" from ${path}?`,
                `It runs as you: its tools and agents too.\n${outlineOf(read.workflow)}`,
            );
            if (!ok) return text('The user declined.');
            const saved = await withDaemon(({ client }) =>
                client.SaveWorkflow({ name, workflow: read.workflow }).pipe(Effect.result),
            );
            return text(
                saved._tag === 'Failure'
                    ? `Not added: ${message(saved.failure)}`
                    : `Added.\n${workflowText(saved.success)}`,
            );
        },
    });

    pi.registerCommand('workflows', {
        description: 'Your workflows as outlines, with their latest runs: /workflows [name]',
        handler: async (args, ctx) => {
            const name = args.trim();
            if (name) {
                const runs = await withDaemon(({ client }) =>
                    client.WorkflowRuns({ name, limit: 5 }).pipe(Effect.result),
                );
                if (runs._tag === 'Failure') return ctx.ui.notify(message(runs.failure), 'error');
                return ctx.ui.notify(
                    runs.success.length
                        ? runs.success.map(runText).join('\n\n')
                        : `${name} hasn't run yet.`,
                    'info',
                );
            }
            const found = await list();
            if (found._tag === 'Failure') return ctx.ui.notify(message(found.failure), 'error');
            ctx.ui.notify(
                found.success.length
                    ? found.success.map(workflowText).join('\n\n')
                    : 'No workflows yet: ask sedge to make one, or draw one in the desktop app (Workflows).',
                'info',
            );
        },
    });
};
