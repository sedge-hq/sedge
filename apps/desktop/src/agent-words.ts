// What an agent's page says about each setting: its value, or sedge's that it falls back to, and
// the SaveAgent change a control makes. Plain logic with no nsh (test/agent-words.test.ts).

export type BackgroundMode = 'ask' | 'auto' | 'yolo';
export const backgroundLabel = { ask: 'Ask first', auto: 'Auto', yolo: 'Run freely' };
export const backgroundOptions = [
    {
        value: 'ask',
        label: 'Ask first',
        detail: 'Review setup changes and actions that need permission.',
    },
    {
        value: 'auto',
        label: 'Auto',
        detail: 'A model checks tool calls. It asks when unsure. You still review setup changes.',
    },
    {
        value: 'yolo',
        label: 'Run freely (YOLO)',
        detail: 'Run tools and change settings without asking. Blocked actions stay blocked. You still sign in yourself.',
    },
];

export type Policy = 'allow' | 'ask' | 'deny';
export type Kinds = Partial<
    Record<'message' | 'approval' | 'finished' | 'goal' | 'problem', boolean>
>;
export type AllowDeny = { allow?: string[]; deny?: string[] };
export type AgentSettings = {
    icon?: string | null;
    color?: string | null;
    model?: string | null;
    thinking?: string | null;
    triageModel?: string | null;
    workspace?: string | null;
    permissions?: {
        mode?: BackgroundMode;
        bash?: Policy;
        write?: Policy;
        mcp?: Policy;
        signals?: { bash?: Policy; write?: Policy; mcp?: Policy };
    } | null;
    limits?: {
        runsPerHour?: number;
        subagents?: number;
        dailyTokens?: number;
        dailyCost?: number;
    } | null;
    tools?: AllowDeny | null;
    mcp?: AllowDeny | null;
    notifications?: {
        enabled?: boolean;
        system?: 'auto' | 'always' | 'never';
        kinds?: Kinds;
    } | null;
};

/** sedge's own permission defaults (packages/daemon/src/host.ts: toolPolicy). */
export const DEFAULT_POLICY: Record<'bash' | 'write' | 'mcp', Policy> = {
    bash: 'ask',
    write: 'allow',
    mcp: 'ask',
};

/** sedge's tools that an agent always keeps (it can't deny them). */
export const CORE_TOOLS = ['send_message', 'tell', 'tool_search'];

/** The tools an agent's allow and deny lists can name: pi's, then sedge's. */
export const KNOWN_TOOLS = [
    'read',
    'write',
    'edit',
    'bash',
    'grep',
    'find',
    'ls',
    'run_in_background',
    'recall',
    'history',
    'manual',
    'act',
    'set_timer',
    'cancel_timer',
    'list_timers',
    'set_goal',
    'set_state',
    'get_state',
    'subagent',
    'create_agent',
    'remove_agent',
    'create_signal',
    'update_signal',
    'set_model',
    ...CORE_TOOLS,
];

/** One setting as the page shows it: its value, and whether it's the agent's own or sedge's. */
export type Shown<V> = { value: V; own: boolean };

export const shown = <V>(own: V | null | undefined, sedge: V): Shown<V> =>
    own === undefined || own === null ? { value: sedge, own: false } : { value: own, own: true };

/** "uses sedge's (ask)" or "ask", for the detail line. */
export const describe = <V>(s: Shown<V>, words: (v: V) => string) =>
    s.own ? words(s.value) : `uses sedge's (${words(s.value)})`;

/** A change to one key of a nested setting, keeping the rest; null when nothing is left. */
export function withKey<T extends Record<string, unknown>>(
    current: T | null | undefined,
    key: keyof T,
    value: unknown,
): T | null {
    const next: Record<string, unknown> = { ...current };
    if (value === undefined || value === null) delete next[key as string];
    else next[key as string] = value;
    return Object.keys(next).length ? (next as T) : null;
}

/** The signals' permissions, one key changed. */
export function withSignalKey(
    current: AgentSettings['permissions'],
    key: 'bash' | 'write' | 'mcp',
    value: Policy | null,
): AgentSettings['permissions'] {
    const signals = withKey(current?.signals ?? null, key, value);
    return withKey(current ?? null, 'signals', signals);
}

/** The mode of an allow/deny list. */
export type ListMode = 'all' | 'only' | 'except';
export const modeOf = (list: AllowDeny | null | undefined): ListMode =>
    list?.allow ? 'only' : list?.deny?.length ? 'except' : 'all';

/** The list with `name` switched in or out under `mode` (core tools never go into a deny list). */
export function toggled(
    list: AllowDeny | null | undefined,
    mode: ListMode,
    name: string,
): AllowDeny | null {
    if (mode === 'all') return null;
    if (mode === 'except' && CORE_TOOLS.includes(name)) return list ?? null;
    const key = mode === 'only' ? 'allow' : 'deny';
    const names = new Set(list?.[key] ?? []);
    if (names.has(name)) names.delete(name);
    else names.add(name);
    return { [key]: [...names] };
}

/** A whole number from what's typed, or null for empty (sedge's). */
export function numberOrNull(text: string): number | null | 'bad' {
    const t = text.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? n : 'bad';
}

/** "12,400 of 50,000 tokens · $0.31 of $2.00 today". */
export function usageWords(
    today: { tokens: number; cost: number } | undefined,
    limits: { dailyTokens?: number; dailyCost?: number } | null | undefined,
): string {
    const t = today ?? { tokens: 0, cost: 0 };
    const tokens = `${t.tokens.toLocaleString('en-US')}${limits?.dailyTokens ? ` of ${limits.dailyTokens.toLocaleString('en-US')}` : ''} tokens`;
    const cost = `$${t.cost.toFixed(2)}${limits?.dailyCost ? ` of $${limits.dailyCost.toFixed(2)}` : ''}`;
    return `${tokens} · ${cost} today`;
}

/** How full its own budget is, 0 to 1 (the fuller of tokens and cost); null with no budget. */
export function budgetShare(
    today: { tokens: number; cost: number } | undefined,
    limits: { dailyTokens?: number; dailyCost?: number } | null | undefined,
): number | null {
    const t = today ?? { tokens: 0, cost: 0 };
    const parts = [
        limits?.dailyTokens ? t.tokens / limits.dailyTokens : null,
        limits?.dailyCost ? t.cost / limits.dailyCost : null,
    ].filter((x): x is number => x !== null);
    return parts.length ? Math.min(1, Math.max(...parts)) : null;
}
