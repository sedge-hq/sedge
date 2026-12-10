import type { Verdict } from './judge';
/** The run the agent is in: which conversation, what woke it, where it works. */
export interface RunContext {
    readonly thread: string;
    /** What the events in this run came from (`telegram`, `timer`, `approval`, `cli`, a signal). */
    readonly sources: ReadonlyArray<string>;
    readonly cwd: string;
    /**
     * Woken by outside content: a signal's events, or what a run woken by one passed on (a tell,
     * a subagent's task or answer). Its risky tools follow the stricter `permissions.signals`.
     */
    readonly untrusted?: boolean | undefined;
    /** What it was asked to do: the events that woke it, as data (for the judge). */
    readonly task?: string | undefined;
    /** Tools the run's agent may not use, which its prompt then doesn't mention either. */
    readonly hideTool?: ((toolName: string) => boolean) | undefined;
}

export interface TimerSpec {
    readonly prompt: string;
    /** A delay such as `30m`, `2h`, `1d` (a follow-up). */
    readonly in?: string | undefined;
    /** An ISO date-time (a follow-up). */
    readonly at?: string | undefined;
    /** Five-field cron, in the machine's time zone (a recurring schedule). */
    readonly cron?: string | undefined;
    /** For a schedule: when it stops, as a delay from now (`2h`, `7d`) or an ISO date-time. */
    readonly until?: string | undefined;
    /** Every time sedge starts (after an update, a restart, the machine waking up from off). */
    readonly startup?: boolean | undefined;
    readonly name?: string | undefined;
}

/** What the agent sends the user: Markdown text, buttons to pick from, files to attach. */
export interface Outgoing {
    readonly text: string;
    readonly choices?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
    readonly files?: ReadonlyArray<{ readonly path: string; readonly caption?: string }>;
}

export type ToolDecision =
    | { readonly allow: true }
    | {
          readonly allow: false;
          readonly reason: string;
          /**
           * Auto mode: a judge model decides first (`model`, as `provider/model`; the cheap one when
           * unset). It allows, refuses, or isn't sure: then `otherwise` is what happens, asking the user.
           * Whatever doesn't know about judging refuses, as `reason` says.
           */
          readonly judge?:
              | {
                    readonly model?: string | undefined;
                    readonly call: string;
                    readonly otherwise: () => Promise<ToolDecision>;
                    /** Told what the judge said, for the log. */
                    readonly onVerdict?: (verdict: Verdict) => void;
                }
              | undefined;
      };

/**
 * What the daemon gives the agent: memory, the outbox, timers and the permission policy. The agent
 * package stays free of storage; the daemon implements this over its stores.
 */
export interface AgentHost {
    /**
     * Sedge's part of the system prompt: who the agent is and how it works, the same for every run of
     * a conversation. Re-read before each request; pi-durable sends what changed as a new system
     * message, so earlier turns (and the provider's prompt cache) stay as they were.
     */
    readonly systemPrompt: (run: RunContext) => Promise<string>;
    /**
     * What changes from run to run, each its own section so only the one that changed is sent again:
     * `run` (who watches it, outside content), `agents` (the other agents, the actions on offer) and
     * `memory` (the memory index). Never empty, so the sections keep their order. None for subagents,
     * whose prompt has it all.
     */
    readonly runSections?: (
        run: RunContext,
    ) => Promise<
        { readonly run: string; readonly agents: string; readonly memory: string } | undefined
    >;
    /**
     * What became of events that never reached a conversation: a signal's last events (filtered,
     * throttled, skipped by triage, handled by a reaction) or a workflow's last runs.
     */
    readonly history?: (
        run: RunContext,
        args: { readonly signal?: string; readonly workflow?: string },
    ) => Promise<string>;
    readonly send: (run: RunContext, message: Outgoing) => Promise<string>;
    /** Puts a message in another agent's inbox; its answer comes back the same way. */
    readonly tell: (run: RunContext, agent: string, message: string) => Promise<string>;
    /**
     * Starts a subagent on `task`, in a conversation of its own; its answer comes back to this
     * conversation as a new event. `key` is the same for a call a restart runs again, so it starts
     * one subagent, not two.
     */
    readonly subagent: (run: RunContext, task: string, key: string) => Promise<string>;
    /**
     * Starts a pool of subagents: tasks in stages (a stage starts once the one before is done, with
     * what it found), each result checked against `check` when given. One report comes back.
     */
    readonly subagents: (
        run: RunContext,
        tasks: ReadonlyArray<{ readonly task: string; readonly stage?: number | undefined }>,
        check: string | undefined,
        key: string,
    ) => Promise<string>;
    /** Keeps this conversation working toward `goal`, round after round, until it's met; '' stops. */
    readonly setGoal: (run: RunContext, goal: string, rounds?: number) => Promise<string>;
    /** Runs a command in the background; when it ends, this conversation hears how it went. */
    readonly runInBackground: (
        run: RunContext,
        input: {
            readonly command: string;
            readonly name?: string | undefined;
            readonly timeout?: string | undefined;
        },
    ) => Promise<string>;
    /** Named values (`mode = away`): one, or all of them, as text for the agent. */
    readonly getState: (run: RunContext, name?: string) => Promise<string>;
    /** Sets a named value, or forgets it when `value` is undefined. */
    readonly setState: (
        run: RunContext,
        name: string,
        value: string | number | boolean | undefined,
    ) => Promise<string>;
    readonly setTimer: (run: RunContext, spec: TimerSpec) => Promise<string>;
    readonly listTimers: (run: RunContext) => Promise<string>;
    readonly cancelTimer: (run: RunContext, id: string) => Promise<boolean>;
    /** Does one of a connection's actions (publish on MQTT, post to Slack); what happened. */
    readonly act: (
        run: RunContext,
        connection: string,
        action: string,
        input: Record<string, unknown>,
    ) => Promise<string>;
    /** The `manual` tool: sedge's docs and the installed kinds, searched or read. */
    readonly manual: (
        run: RunContext,
        request: {
            readonly search?: ReadonlyArray<string> | undefined;
            readonly read?: ReadonlyArray<string> | undefined;
            readonly page?: number | undefined;
        },
    ) => Promise<string>;
    /** Sets something up (an agent, a package, a signal) once the user approved exactly this call. */
    readonly setUp: (
        run: RunContext,
        toolName: string,
        input: Record<string, unknown>,
    ) => Promise<string>;
    /** The signals connected, and the kinds of signals that can be. */
    readonly signals: (run: RunContext) => Promise<string>;
    /** The workflows, as outlines, with their latest runs. */
    readonly workflows: (run: RunContext) => Promise<string>;
    /** The apps and dashboards, in a line each. */
    readonly apps: (run: RunContext) => Promise<string>;
    /** One app: its entry, its page and its records. */
    readonly app: (run: RunContext, name: string) => Promise<string>;
    /** Writes a record into an app, through the outbox; what happened. */
    readonly postToApp: (
        run: RunContext,
        app: string,
        record: {
            readonly id?: string;
            readonly data: Record<string, unknown>;
            readonly merge?: boolean;
        },
    ) => Promise<string>;
    /** An open app's page, through ui-sdk's agent bridge: its snapshot, a query, or actions. */
    readonly appPage: (
        run: RunContext,
        app: string,
        op: 'snapshot' | 'query' | 'act' | 'check',
        input: unknown,
    ) => Promise<string>;
    /** One agent-browser command in sedge's browser session; what it said. */
    readonly browser: (run: RunContext, args: ReadonlyArray<string>) => Promise<string>;
    /** Skills on skills.sh for some words. */
    readonly findSkills: (run: RunContext, query: string) => Promise<string>;
    /** Packages of channels and signals on npm. */
    readonly findPackages: (run: RunContext, query?: string) => Promise<string>;
    readonly checkTool: (
        run: RunContext,
        toolName: string,
        input: Record<string, unknown>,
    ) => Promise<ToolDecision>;
    /**
     * Whether the run's agent may use one of sedge's own tools (`send_message`, `set_timer`…),
     * which don't go through `checkTool`: an agent's settings can take some of them away.
     */
    readonly allowsTool?: (run: RunContext, toolName: string) => Promise<ToolDecision>;
}
