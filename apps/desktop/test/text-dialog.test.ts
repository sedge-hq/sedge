// A tool that asks for text (pi's input dialog, such as a question's "Type something.") gets a
// field in the chat and the typed answer, not a decline that sends it back to its question.
import { describe, expect, test, vi } from 'vitest';

vi.mock('nsh', () => ({
    signal<T>(value: T) {
        const read = () => value;
        read.set = (next: T) => void (value = next);
        return read;
    },
}));
vi.mock('sedge-native', () => ({ Proc: {}, Paths: {} }));
vi.mock('../src/config', () => ({ config: {} }));

const { PiSession } = await import('../src/pi');

function session() {
    const s = new PiSession({} as never, {});
    const sent: Array<Record<string, unknown>> = [];
    (s as unknown as { child: unknown }).child = {
        write: (line: string) => sent.push(JSON.parse(line) as Record<string, unknown>),
    };
    const hear = (r: object) =>
        (s as unknown as { onLine(line: string): void }).onLine(JSON.stringify(r));
    return { s, sent, hear };
}

describe('a tool asking for text', () => {
    test('shows a text card, and the typed answer goes back to the tool', () => {
        const { s, sent, hear } = session();
        hear({
            type: 'extension_ui_request',
            id: 'q1',
            method: 'input',
            title: '[Scope] Which posts?\n\n1. Mine\n2. All\n\nType your answer:',
        });

        const card = s.items().find((i) => i.kind === 'dialog');
        expect(card).toMatchObject({ method: 'text', title: '[Scope] Which posts?' });
        expect(card?.kind === 'dialog' && card.detail).toContain('Type your answer:');
        // Nothing went back yet: it waits for you.
        expect(sent).toEqual([]);

        s.answer(card as Extract<typeof card, { kind: 'dialog' }>, 'Only posts with a link');
        expect(sent).toEqual([
            { type: 'extension_ui_response', id: 'q1', value: 'Only posts with a link' },
        ]);
        expect(s.items().find((i) => i.kind === 'dialog')).toMatchObject({
            answered: 'Only posts with a link',
        });
    });

    test("an editor's starting text is in the field", () => {
        const { s, hear } = session();
        hear({
            type: 'extension_ui_request',
            id: 'e1',
            method: 'editor',
            title: 'Edit the message',
            prefill: 'Hello',
        });
        expect(s.items().find((i) => i.kind === 'dialog')).toMatchObject({
            method: 'text',
            prefill: 'Hello',
        });
    });
});
