import { SedgeConfig } from '@sedge-hq/core';
import { Cause, Exit, Schema } from 'effect';

/** The settings an app may change with `UpdateConfig`. */
export const EDITABLE = [
    'model',
    'triageModel',
    'titleModel',
    'limits',
    'permissions',
    'sandbox',
    'dreaming',
    'notifications',
    'workspace',
    'piExtensions',
] as const;

/** Settings the daemon reads when it starts: a change to one applies after a restart. */
export const ON_RESTART: ReadonlyArray<string> = [
    'workspace',
    'permissions',
    'sandbox',
    'triageModel',
    'piExtensions',
    'dreaming',
];

/** Settings with requests of their own, which check what they need to and do the rest. */
const MANAGED: Readonly<Record<string, string>> = {
    connections: 'Connect, UpdateSignal and Disconnect',
    agents: 'SaveAgent and RemoveAgent',
    accounts: 'StartSignIn and SignOut',
};

/** The settings in `changes` that name a model (checked against the models you're logged in to). */
export const MODEL_KEYS = ['model', 'triageModel', 'titleModel'] as const;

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
