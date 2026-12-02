/** As much of an approval as fits in one chat message. */
const SHOWN = 3200;

/**
 * What the user approves: the whole call, not a summary of it. The command in full; for a write,
 * the content; for an edit, each change. Anything past one message is cut, and says so.
 */
export const describeCall = (toolName: string, input: Record<string, unknown>) => {
    const edits = Array.isArray(input.edits)
        ? (input.edits as ReadonlyArray<{ oldText?: unknown; newText?: unknown }>)
        : undefined;
    const full =
        typeof input.command === 'string'
            ? `${toolName}: ${input.command}`
            : typeof input.path === 'string' && typeof input.content === 'string'
              ? `${toolName} ${input.path}:\n${input.content}`
              : typeof input.path === 'string' && edits
                ? `${toolName} ${input.path}:\n${edits
                      .map((e) => `- ${String(e.oldText)}\n+ ${String(e.newText)}`)
                      .join('\n\n')}`
                : `${toolName}: ${JSON.stringify(input, null, 2)}`;
    return full.length > SHOWN
        ? `${full.slice(0, SHOWN)}\n\n… cut here: ${(full.length - SHOWN).toLocaleString()} more characters aren't shown. Deny unless you know what the rest is.`
        : full;
};
