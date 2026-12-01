import type { SedgePaths } from '@sedge-hq/core';
import { join } from 'node:path';

/** sedge itself: the agent you talk to unless a channel belongs to another. */
export const MAIN = 'main';

/** An agent's conversation. `main` keeps its old name, `main`; the others are `agent:<name>`. */
export const threadOf = (agent: string) => (agent === MAIN ? MAIN : `agent:${agent}`);

const SUBAGENT = '#sub:';

/** A subagent's conversation: its parent's thread with the subagent's id after it. */
export const subagentThread = (parent: string, id: string) => `${parent}${SUBAGENT}${id}`;

/** The thread that started a subagent, and the subagent's id; `undefined` for any other thread. */
export const subagentOf = (thread: string) => {
    const at = thread.lastIndexOf(SUBAGENT);
    return at < 0
        ? undefined
        : { parent: thread.slice(0, at), id: thread.slice(at + SUBAGENT.length) };
};

const SIGNAL = '#signal:';

/** A signal's own conversation (`"thread": "own"`): its agent's thread with the signal's name after it. */
export const signalThread = (agent: string, signal: string) =>
    `${threadOf(agent)}${SIGNAL}${signal}`;

const EVENT = '#event:';

/** One event's own conversation (`"thread": "each"`): the signal's, with the event's id after it. */
export const eventThread = (agent: string, signal: string, id: string) =>
    `${signalThread(agent, signal)}${EVENT}${id}`;

/** The signal whose own (or one event's) conversation this is, or `undefined` for any other thread. */
export const signalOf = (thread: string) => {
    const base = subagentOf(thread)?.parent ?? thread;
    const at = base.indexOf(SIGNAL);
    if (at < 0) return undefined;
    const rest = base.slice(at + SIGNAL.length);
    const event = rest.indexOf(EVENT);
    return event < 0 ? rest : rest.slice(0, event);
};

/**
 * The agent a thread belongs to; a subagent belongs to the agent that started it, and a signal's
 * own conversation to the signal's agent. Terminal tasks (`cli:…`) and dreaming are sedge's own,
 * so `main`.
 */
export const agentOf = (thread: string): string => {
    const sub = subagentOf(thread);
    if (sub) return agentOf(sub.parent);
    const at = thread.indexOf(SIGNAL);
    const base = at < 0 ? thread : thread.slice(0, at);
    return base.startsWith('agent:') ? base.slice(6) : MAIN;
};

/** Each agent's memory folder: `main`'s is the memory folder itself, the others' are inside it. */
export const memoryOf = (paths: SedgePaths, agent: string) =>
    agent === MAIN ? paths.memory : join(paths.memory, 'agents', agent);

/**
 * Whether an app may post the user's message into this conversation: an agent's (`main`,
 * `agent:<name>` for an agent that exists), a signal's own or one event's, a subagent's. Not
 * terminal tasks (`cli:…`) or dreaming.
 */
export const postable = (thread: string, agents: ReadonlyArray<string>) =>
    /^(main|agent:[a-z][a-z0-9-]*)(#signal:[a-z][a-z0-9-]*(#event:[\w-]+)?)?(#sub:[\w-]+)?$/.test(
        thread,
    ) && [MAIN, ...agents].includes(agentOf(thread));
