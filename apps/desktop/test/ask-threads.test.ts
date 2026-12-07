import { describe, expect, it } from 'vitest';
import { savedIn } from '../src/ask-places';

const call = (tool: string, name: string) =>
    JSON.stringify({
        type: 'message',
        message: { content: [{ type: 'toolCall', name: tool, arguments: { name, html: '…' } }] },
    });

describe('the chats that worked on an app, for its Ask sedge panel', () => {
    it('include a chat that saved that app, and not one that saved another', () => {
        expect(savedIn(call('save_app', 'cover-flow'), 'save_app', 'cover-flow')).toBe(true);
        expect(savedIn(call('save_app', 'cover-flow-2'), 'save_app', 'cover-flow')).toBe(false);
        expect(savedIn(call('save_dashboard', 'cover-flow'), 'save_app', 'cover-flow')).toBe(false);
        expect(savedIn('{"text":"tell me about cover-flow"}', 'save_app', 'cover-flow')).toBe(
            false,
        );
    });
});
