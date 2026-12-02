// The app's only way to bind keys: a keystroke the platform keeps is left out, and one NSH
// refuses anyway is logged and skipped, so a bad shortcut never stops the app (or the component
// binding it) from starting. Arrows and Page Up/Down repeat while held, so a list keeps moving.
import { keymap, type KeyBindingOptions } from 'nsh';
import process from 'process';
import { repeats, splitReserved } from './chords';

type Handler = (e: { keystroke: string }) => void;

export function bindKeys(
    bindings: Record<string, Handler>,
    options?: KeyBindingOptions,
): () => void {
    let os = '';
    try {
        os = process.platform;
    } catch {
        // Unknown: NSH's own check below still catches a reserved keystroke.
    }
    const { allowed, refused } = splitReserved(bindings, os);
    for (const keystroke of refused)
        console.warn(`keys: ${keystroke} is kept by the system on ${os}, so it isn't bound`);
    const removers: Array<() => void> = [];
    for (const [keystroke, handler] of Object.entries(allowed)) {
        try {
            removers.push(
                keymap.bind(keystroke, handler, { repeat: repeats(keystroke), ...options }),
            );
        } catch (error) {
            console.error(
                `keys: ${keystroke} could not be bound: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
    return () => {
        for (const remove of removers) remove();
    };
}
