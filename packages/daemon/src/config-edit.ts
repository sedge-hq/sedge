import { isEmoji, SedgeConfig } from '@sedge-hq/core';
import { Cause, Exit, Schema } from 'effect';

/** The settings an app may change with `UpdateConfig`. */
export const EDITABLE = [
    'model',
    'triageModel',
    'titleModel',
    'judgeModel',
    'limits',
    'permissions',
    'sandbox',
    'dreaming',
    'notifications',
    'workspace',
    'piExtensions',
    'icons',
] as const;

/** Settings the daemon reads when it starts: a change to one applies after a restart. */
export const ON_RESTART: ReadonlyArray<string> = [
    'workspace',
    'sandbox',
    'piExtensions',
    'dreaming',
];

/** Settings with requests of their own, which check what they need to and do the rest. */
const MANAGED: Readonly<Record<string, string>> = {
    connections: 'Connect, UpdateSignal and Disconnect',
    agents: 'SaveAgent and RemoveAgent',
    accounts: 'StartSignIn and SignOut',
};

/** What a connector's icon may be keyed by: `kind:x-publisher`, `mcp:github`, … */
export const ICON_KEY = /^(kind|mcp|account|extension):\S+$/;

/** Why `icons` in a change can't be taken: a key that names no kind of connector, or no emoji. */
const iconProblem = (icons: unknown): string | undefined => {
    if (!isObject(icons)) return undefined;
    for (const [key, icon] of Object.entries(icons)) {
        if (!ICON_KEY.test(key))
            return `"${key}" isn't a connector: write kind:<name>, mcp:<server>, account:<name> or extension:<package>.`;
        if (icon !== null && (typeof icon !== 'string' || !isEmoji(icon)))
            return `${JSON.stringify(icon)} isn't an icon: give one emoji (🐦, 📬, 🛰️).`;
    }
    return undefined;
};

/** The settings in `changes` that name a model (checked against the models you're logged in to). */
export const MODEL_KEYS = ['model', 'triageModel', 'titleModel', 'judgeModel'] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** JSON Merge Patch (RFC 7386): objects merge, `null` removes, anything else replaces. */
export const mergePatch = (target: unknown, patch: unknown): unknown => {
    if (!isObject(patch)) return patch;
    const result: Record<string, unknown> = isObject(target) ? { ...target } : {};
    for (const [key, value] of Object.entries(patch)) {
        if (value === null) delete result[key];
        else result[key] = mergePatch(result[key], value);
    }
    return result;
};

const decode = Schema.decodeUnknownExit(SedgeConfig, { onExcessProperty: 'error' });

/**
 * The config with `changes` applied, checked against the schema, and which changed settings apply
 * only after a restart; or why the changes can't be made.
 */
export const applyChanges = (
    config: SedgeConfig,
    changes: Readonly<Record<string, unknown>>,
):
    | { readonly next: SedgeConfig; readonly restart: ReadonlyArray<string> }
    | { readonly error: string } => {
    for (const key of Object.keys(changes)) {
        const managed = MANAGED[key];
        if (managed) return { error: `${key} has requests of its own: ${managed}.` };
        if (!(EDITABLE as ReadonlyArray<string>).includes(key))
            return { error: `There's no setting "${key}". Settings: ${EDITABLE.join(', ')}.` };
    }
    const icons = iconProblem(changes.icons);
    if (icons) return { error: icons };
    const exit = decode(mergePatch(config, changes));
    if (Exit.isFailure(exit)) {
        const why = Cause.pretty(exit.cause)
            .split('\n')
            .filter((line) => line.trim() !== '');
        return { error: `That doesn't fit the config: ${why.slice(0, 3).join(' ').trim()}` };
    }
    const restart = Object.keys(changes).filter(
        (key) =>
            ON_RESTART.includes(key) &&
            JSON.stringify((config as Record<string, unknown>)[key]) !==
                JSON.stringify((exit.value as Record<string, unknown>)[key]),
    );
    return { next: exit.value, restart };
};
