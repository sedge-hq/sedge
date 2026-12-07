import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { matchesKey, truncateToWidth } from '@earendil-works/pi-tui';
import { secretInputTitle } from '@sedge-hq/core';

/** Bracketed paste wraps pasted text in these markers. */
const PASTE_MARKERS = ['\u001b[200~', '\u001b[201~'];

const isPrintable = (text: string) => {
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return false;
    }
    return true;
};

/**
 * A text field that shows dots instead of what is typed. Enter gives exactly what was typed, Esc (or
 * `signal`) nothing. Enter on an empty field does nothing unless `empty`: closing on a stray Enter
 * would send what is typed next, the secret, to the chat.
 */
export const askHidden = (
    ctx: ExtensionContext,
    title: string,
    options: {
        readonly detail?: string | undefined;
        /** The line that says what the keys do. */
        readonly keys: string;
        readonly empty?: boolean;
        readonly signal?: AbortSignal;
    },
) =>
    ctx.ui.custom<string | undefined>((tui, theme, _keys, done) => {
        let value = '';
        const close = () => done(undefined);
        options.signal?.addEventListener('abort', close, { once: true });
        return {
            render: (width: number) =>
                [
                    '',
                    theme.bold(title),
                    ...(options.detail ? [theme.fg('muted', options.detail)] : []),
                    '',
                    `${theme.fg('accent', '›')} ${'•'.repeat(value.length)}${theme.inverse(' ')}`,
                    '',
                    theme.fg('dim', options.keys),
                ].map((line) => truncateToWidth(line, width)),
            handleInput: (data: string) => {
                if (matchesKey(data, 'enter')) {
                    if (value.trim() || options.empty) done(value);
                    return;
                }
                if (matchesKey(data, 'escape')) return done(undefined);
                if (matchesKey(data, 'backspace')) value = value.slice(0, -1);
                else {
                    const text = PASTE_MARKERS.reduce(
                        (t, marker) => t.replaceAll(marker, ''),
                        data,
                    );
                    // Printable text only: control keys and escape sequences are ignored.
                    if (text && isPrintable(text)) value += text;
                }
                tui.requestRender();
            },
            invalidate: () => {},
            dispose: () => options.signal?.removeEventListener('abort', close),
        };
    });

/**
 * Asks for a secret to keep: a bot token or a password. What is typed goes from this dialog to the
 * daemon and into ~/.sedge/.env; it is never part of the conversation, so the model never sees it.
 */
export const askSecret = async (
    ctx: ExtensionContext,
    title: string,
    detail?: string,
    optional = false,
) =>
    (ctx.mode === 'rpc'
        ? // The desktop app (it sets SEDGE_SECRET_INPUT) shows a hidden field of its own; another
          // program driving sedge couldn't, and a custom dialog there is always cancelled.
          process.env.SEDGE_SECRET_INPUT
            ? await ctx.ui.input(secretInputTitle({ title, detail, optional }))
            : undefined
        : await askHidden(ctx, title, {
              detail,
              keys: 'enter save · esc cancel · hidden, and never sent to the model',
              empty: optional,
          })
    )?.trim() || undefined;
