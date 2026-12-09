import { describe, expect, it } from 'vitest';
import { buttonClick, message, splitMessage } from './bot';

describe('splitMessage', () => {
    it('keeps every line and never exceeds the limit', () => {
        const text = Array.from({ length: 300 }, (_, i) => `line ${i} ${'x'.repeat(i % 40)}`).join(
            '\n',
        );
        const chunks = splitMessage(text, 500);
        expect(chunks.every((chunk) => chunk.length <= 500)).toBe(true);
        expect(chunks.join('\n')).toBe(text);
    });

    it('splits a long paragraph between words', () => {
        const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
        const chunks = splitMessage(words, 500);
        expect(chunks.every((chunk) => chunk.length <= 500)).toBe(true);
        expect(chunks.join(' ')).toBe(words);
    });

    it('closes a code block cut in two and opens it again in the next part', () => {
        const code = Array.from({ length: 60 }, (_, i) => `const x${i} = ${i};`).join('\n');
        const chunks = splitMessage(`Here:\n\`\`\`ts\n${code}\n\`\`\`\nDone.`, 400);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.every((chunk) => chunk.length <= 400)).toBe(true);
        for (const chunk of chunks) {
            // Every part has its fences paired, so each renders as code.
            expect(chunk.match(/```/g)?.length ?? 0).toSatisfy((n: number) => n % 2 === 0);
        }
        expect(chunks[1]).toMatch(/^```ts\n/);
        expect(chunks.at(-1)).toMatch(/Done\.$/);
    });
});

describe('reading events', () => {
    it("keeps a DM's text, files and the message it replies to, and nothing it can't read", () => {
        expect(
            message({
                id: '2',
                channel_id: 'D1',
                author: { id: 'U1', username: 'ann', avatar: 'x' },
                content: 'see this',
                attachments: [
                    { id: 'a', filename: 'p.png', content_type: 'image/png', url: 'https://cdn/p' },
                    { id: 'b' },
                ],
                message_reference: { message_id: '1' },
                referenced_message: {
                    id: '1',
                    channel_id: 'D1',
                    author: { id: 'B1', bot: true },
                    content: 'hi',
                },
                mentions: [],
            }),
        ).toEqual({
            id: '2',
            channel_id: 'D1',
            author: { id: 'U1', username: 'ann' },
            content: 'see this',
            attachments: [{ id: 'a', filename: 'p.png', type: 'image/png', url: 'https://cdn/p' }],
            reference: '1',
            replyTo: {
                id: '1',
                channel_id: 'D1',
                author: { id: 'B1', bot: true },
                content: 'hi',
                attachments: [],
            },
        });
        expect(message({ id: '3', channel_id: 'D1' })).toBeUndefined();
    });

    it('reads only button clicks among interactions, from a DM or a server', () => {
        const base = { id: 'i', token: 't', channel_id: 'D1', data: { custom_id: 'yes' } };
        expect(buttonClick({ ...base, type: 3, user: { id: 'U1' } })).toEqual({
            id: 'i',
            token: 't',
            channel_id: 'D1',
            user: { id: 'U1' },
            custom_id: 'yes',
        });
        expect(
            buttonClick({ ...base, type: 3, guild_id: 'G', member: { user: { id: 'U1' } } }),
        ).toMatchObject({ guild_id: 'G', user: { id: 'U1' } });
        // A slash command is not a click.
        expect(buttonClick({ ...base, type: 2, user: { id: 'U1' } })).toBeUndefined();
    });
});
