import type { AgentEntry, Permissions, SedgeConfig, SedgePaths } from '@sedge-hq/core';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { privateGuard } from './private';
import { MAIN } from './threads';

/**
 * Each agent's own settings (`agents.<name>` in config.json) over sedge's: permissions, limits,
 * tools, MCP servers and its workspace. `main` is sedge itself, and has only sedge's.
 */

/** An agent's entry; `undefined` for `main` and for an agent that isn't in the config. */
export const agentEntry = (config: SedgeConfig, agent: string): AgentEntry | undefined =>
    agent === MAIN ? undefined : config.agents?.[agent];

/** The permissions an agent's runs go by: its own, key by key, over sedge's. */
export const permissionsFor = (config: SedgeConfig, agent: string): Permissions | undefined => {
    const own = agentEntry(config, agent)?.permissions;
    if (!own) return config.permissions;
    const base = config.permissions ?? {};
    const signals = base.signals || own.signals ? { ...base.signals, ...own.signals } : undefined;
    return { ...base, ...own, ...(signals ? { signals } : {}) };
};

export type AgentLimits = NonNullable<AgentEntry['limits']>;

/**
 * An agent's runs per hour and subagents at once: its own, else sedge's. Its daily budget is
 * apart (`dailyTokens`, `dailyCost`): sedge's still caps the total.
 */
export const limitsFor = (config: SedgeConfig, agent: string) => {
    const own = agentEntry(config, agent)?.limits;
    return {
        runsPerHour: own?.runsPerHour ?? config.limits?.runsPerHour,
        subagents: own?.subagents ?? config.limits?.subagents,
        /** Where the numbers come from, for what the agent and the user are told. */
        runsPerHourSetting:
            own?.runsPerHour !== undefined
                ? `agents.${agent}.limits.runsPerHour`
                : 'limits.runsPerHour',
        subagentsSetting:
            own?.subagents !== undefined ? `agents.${agent}.limits.subagents` : 'limits.subagents',
    };
};

/**
 * sedge's tools an agent always has, whatever its `tools` say: `send_message` is the only way an
 * unwatched run reaches the user (with what it found, or what it's waiting for), `tell` is how
 * agents answer each other (a message from another agent asks for its answer by `tell`), and
 * `tool_search` loads deferred tools (MCP servers' tools are deferred), each of which goes
 * through the same check, so denying it would hide allowed tools and keep nothing out.
 */
export const CORE_TOOLS: ReadonlySet<string> = new Set(['send_message', 'tell', 'tool_search']);

const sanitized = (server: string) => server.replace(/[^A-Za-z0-9_]/g, '_');

/** Whether `toolName` is one of `server`'s tools, named the way pi-mcp names them. */
const fromServer = (toolName: string, server: string) =>
    toolName.startsWith(`mcp__${sanitized(server)}__`);

/** The MCP server a tool's name says it comes from, as best the name tells. */
const serverOf = (toolName: string) => toolName.slice(5).split('__')[0] ?? toolName;

/**
 * Why an agent may not use a tool (its `tools` and `mcp` settings), or `undefined` when it may.
 * `tools.allow` is for sedge's and pi's own tools; MCP tools (`mcp__<server>__<tool>`) go by
 * `mcp`, and `tools.deny` can name one too.
 */
export const toolRefusal = (
    config: SedgeConfig,
    agent: string,
    toolName: string,
): string | undefined => {
    if (CORE_TOOLS.has(toolName)) return undefined;
    const entry = agentEntry(config, agent);
    if (!entry) return undefined;
    const { tools, mcp } = entry;
    if (tools?.deny?.includes(toolName))
        return `${toolName} is denied to the agent "${agent}" (agents.${agent}.tools.deny).`;
    if (toolName.startsWith('mcp__')) {
        const denied = mcp?.deny?.find((server) => fromServer(toolName, server));
        if (denied)
            return `${toolName} comes from the MCP server "${denied}", which the agent "${agent}" may not use (agents.${agent}.mcp.deny).`;
        if (mcp?.allow && !mcp.allow.some((server) => fromServer(toolName, server)))
            return `${toolName} comes from the MCP server "${serverOf(toolName)}", which isn't one the agent "${agent}" may use (agents.${agent}.mcp.allow: ${mcp.allow.join(', ') || 'none'}).`;
        return undefined;
    }
    if (tools?.allow && !tools.allow.includes(toolName))
        return `${toolName} isn't one of the tools the agent "${agent}" may use (agents.${agent}.tools.allow).`;
    return undefined;
};

/** `~` and `~/…` as the home folder. */
export const expandHome = (path: string) =>
    path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path;

/** A workspace setting as a folder: absolute (or from `~`), else `undefined`. */
const asFolder = (setting: string | undefined) => {
    if (setting === undefined || setting.trim() === '') return undefined;
    const expanded = expandHome(setting.trim());
    return isAbsolute(expanded) ? resolve(expanded) : undefined;
};

/**
 * An agent's own workspace, made when missing; `undefined` when it has none (or one sedge can't
 * use: not absolute, or among sedge's own files), so its runs use sedge's.
 */
export const ownWorkspace = (
    config: SedgeConfig,
    agent: string,
    paths: SedgePaths,
    workspace: string,
): string | undefined => {
    const folder = asFolder(agentEntry(config, agent)?.workspace);
    if (folder === undefined || privateGuard(paths, workspace).isPrivate(folder)) return undefined;
    try {
        mkdirSync(folder, { recursive: true });
    } catch {
        return undefined;
    }
    return folder;
};

/** Where an agent's runs that don't come from a terminal work: its own workspace, else sedge's. */
export const workspaceFor = (
    config: SedgeConfig,
    agent: string,
    paths: SedgePaths,
    workspace: string,
) => ownWorkspace(config, agent, paths, workspace) ?? workspace;

/**
 * What's wrong with an agent's settings, or `undefined`: checked when it's saved, so a mistake
 * shows then rather than as a quietly ignored setting.
 */
export const checkAgentSettings = (
    name: string,
    entry: AgentEntry,
    paths: SedgePaths,
    workspace: string,
): string | undefined => {
    if (entry.workspace !== undefined) {
        const folder = asFolder(entry.workspace);
        if (folder === undefined)
            return `The workspace must be an absolute folder, or start with ~ ("${entry.workspace}" is neither).`;
        if (privateGuard(paths, workspace).isPrivate(folder))
            return `${entry.workspace} is among sedge's own files, which no run may touch; pick a folder outside ${paths.home}, or inside its workspace.`;
    }
    const core = entry.tools?.deny?.filter((tool) => CORE_TOOLS.has(tool)) ?? [];
    if (core.length > 0)
        return `${core.join(', ')} can't be denied: every agent needs ${core.length === 1 ? 'it' : 'them'} (sedge's core tools are ${[...CORE_TOOLS].join(', ')}).`;
    for (const [key, value] of Object.entries(entry.limits ?? {})) {
        if (typeof value === 'number' && !(Number.isFinite(value) && value >= 0))
            return `agents.${name}.limits.${key} must be a number, 0 or more.`;
    }
    return undefined;
};
