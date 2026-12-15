import { Schema } from 'effect';

const line = (length: number) =>
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(length));
const ref = Schema.String.check(Schema.isPattern(/^(?:action|command|tool|note)[1-9]\d?$/));

/** Only public-facing package notes and the names of available capabilities.
 * No transcript, paths, credentials, environment or setup responses. */
export const ExtensionBrief = Schema.Struct({
    model: line(512),
    name: line(214),
    platform: line(32),
    facts: Schema.Array(Schema.Struct({ ref, text: line(400) })).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(48),
    ),
});
export type ExtensionBrief = typeof ExtensionBrief.Type;

/** A plan describes evidence by reference. It cannot supply a command, arguments,
 * an installation URL or a tool invocation to either client. */
export const ExtensionPlan = Schema.Struct({
    summary: line(260),
    steps: Schema.Array(Schema.Struct({ ref, title: line(72), detail: line(340) })).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(7),
    ),
});
export type ExtensionPlan = typeof ExtensionPlan.Type;
