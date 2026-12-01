import { meets, parseCondition } from './conditions';

const DURATION = /^(\d+(?:\.\d+)?)\s*(s|sec|second|m|min|minute|h|hr|hour|d|day|w|week)s?$/i;
const UNIT_MS: Record<string, number> = {
    s: 1_000,
    sec: 1_000,
    second: 1_000,
    m: 60_000,
    min: 60_000,
    minute: 60_000,
    h: 3_600_000,
    hr: 3_600_000,
    hour: 3_600_000,
    d: 86_400_000,
    day: 86_400_000,
    w: 604_800_000,
    week: 604_800_000,
};

/** `30s`, `5m`, `2 hours`, `1d` in milliseconds; `undefined` for anything else. */
export const parseDuration = (text: string): number | undefined => {
    const match = DURATION.exec(text.trim());
    return match ? Number(match[1]) * UNIT_MS[match[2]!.toLowerCase()]! : undefined;
};

/**
 * A moment given as a delay from `now` (`2h`, `7d`) or an ISO date-time, in milliseconds;
 * `undefined` when it's neither.
 */
export const parseMoment = (text: string, now: number = Date.now()): number | undefined => {
    const delay = parseDuration(text);
    if (delay !== undefined) return now + delay;
    const at = Date.parse(text);
    return Number.isNaN(at) ? undefined : at;
};

/** What a signal's events go through before they reach the agent. */
export interface EventOptions {
    /** Only events whose text matches this regular expression (any case). */
    readonly match?: string | undefined;
    /** No events whose text matches this regular expression (any case). */
    readonly ignore?: string | undefined;
    /** Only events that meet this condition on their details: `temperature > 30 and room = kitchen`. */
    readonly when?: string | undefined;
    /** After an event gets through, drop the next ones for this long (`10m`, `1h`). */
    readonly throttle?: string | undefined;
    /** Hold events this long (`30s`, `5m`, `1h`) after the first, and hand them over together. */
    readonly batch?: string | undefined;
    /**
     * Wait until the signal has been quiet this long (`20s`), then wake once: with the last event
     * of the burst, or with all of them (`keep: all`). A burst of saves becomes one run.
     */
    readonly debounce?: string | undefined;
    /** With `debounce`: `last` (the default) hands over the last event of a burst, `all` every one. */
    readonly keep?: 'last' | 'all' | undefined;
    /**
     * A path into the details (`topic`, `path`) that splits the signal: `throttle`, `debounce` and
     * `changes` then apply to each value apart, so the kitchen's alarm doesn't quiet the boiler's.
     */
    readonly per?: string | undefined;
    /** Only events whose value at this path (`payload.state`, or `text`) differs from the last one. */
    readonly changes?: string | undefined;
}

/**
 * The value at a path in an event: `text` is its text, anything else a path into its details
 * (`payload.state`). `undefined` when it isn't there.
 */
export const valueAt = (event: SignalEvent, path: string): unknown => {
    if (path === 'text') return event.text;
    let current: unknown = event.details;
    for (const part of path.split('.')) {
        if (current === null || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
};

const regex = (pattern: string) => new RegExp(pattern, 'i');

/** Why these options can't be used, or `undefined` when they can. */
export const checkEventOptions = (options: EventOptions): string | undefined => {
    for (const key of ['match', 'ignore'] as const) {
        const pattern = options[key];
        if (pattern === undefined) continue;
        try {
            regex(pattern);
        } catch (error) {
            return `${key} is not a regular expression: ${(error as Error).message}`;
        }
    }
    for (const key of ['batch', 'throttle', 'debounce'] as const) {
        const window = options[key];
        if (window !== undefined && parseDuration(window) === undefined) {
            return `Can't read the ${key} window "${window}"; use forms like 30s, 5m, 1h.`;
        }
    }
    if (options.debounce !== undefined && options.batch !== undefined)
        return 'Use batch or debounce, not both: batch hands over a window of events, debounce waits until they stop.';
    if (options.keep !== undefined && options.debounce === undefined)
        return 'keep is for debounce: whether a burst hands over its last event or all of them.';
    if (options.keep !== undefined && options.keep !== 'last' && options.keep !== 'all')
        return 'keep is last or all.';
    for (const key of ['per', 'changes'] as const) {
        const path = options[key];
        if (path !== undefined && !/^[\w-]+(\.[\w-]+)*$/.test(path))
            return `${key} is a path into the event's details, like topic or payload.state.`;
    }
    if (options.when !== undefined) {
        try {
            parseCondition(options.when);
        } catch (error) {
            return `Can't read the condition "${options.when}": ${(error as Error).message}.`;
        }
    }
    return undefined;
};

/** What a signal reported: its text, and the structured details it may carry. */
export interface SignalEvent {
    readonly text: string;
    readonly details?: unknown;
}

/** The event as the agent reads it: its text, then its details as JSON. */
export const eventText = (event: SignalEvent) =>
    event.details === undefined
        ? event.text
        : `${event.text}\n${JSON.stringify(event.details, null, 2)}`;

/** The filter that stops an event (`match`, `ignore` or `when`), or `undefined` when it gets through. */
export const stoppedBy = (
    options: EventOptions,
    event: SignalEvent,
    state: Readonly<Record<string, unknown>> = {},
): 'match' | 'ignore' | 'when' | undefined => {
    const text = eventText(event);
    if (options.match !== undefined && !regex(options.match).test(text)) return 'match';
    if (options.ignore !== undefined && regex(options.ignore).test(text)) return 'ignore';
    if (options.when !== undefined && !meets(parseCondition(options.when), event, state))
        return 'when';
    return undefined;
};

/** Whether an event gets through `match`, `ignore` and `when`. */
export const passes = (
    options: EventOptions,
    event: SignalEvent,
    state: Readonly<Record<string, unknown>> = {},
): boolean => stoppedBy(options, event, state) === undefined;
