/**
 * What a provider said when it turned a request down, as a person reads it. pi keeps the raw error
 * (`400 {"type":"error","error":{"type":"invalid_request_error","message":"You're out of …"}}`);
 * the chat shows the provider's own sentence, and the raw text when there's none to find.
 */
export const modelError = (raw: string | undefined): string | undefined => {
    const text = raw?.trim();
    if (!text) return undefined;
    const start = text.indexOf('{');
    if (start >= 0) {
        try {
            const body = JSON.parse(text.slice(start, text.lastIndexOf('}') + 1)) as {
                message?: unknown;
                error?: { message?: unknown } | string;
            };
            const said =
                typeof body.error === 'object' && typeof body.error?.message === 'string'
                    ? body.error.message
                    : typeof body.error === 'string'
                      ? body.error
                      : typeof body.message === 'string'
                        ? body.message
                        : undefined;
            if (said?.trim()) return said.trim();
        } catch {
            // Not JSON after all: the text as it came.
        }
    }
    return text.length > 600 ? `${text.slice(0, 599)}…` : text;
};
