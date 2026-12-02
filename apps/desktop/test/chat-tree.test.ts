import { describe, expect, it } from 'vitest';
import { treeRows, type TreeNode } from '../src/chat-tree';

const node = (id: string, parentId: string | null, role: string, text: string): TreeNode => ({
    entry: {
        id,
        parentId,
        type: 'message',
        message: { role, content: [{ type: 'text', text }] },
    },
    children: [],
});

describe('/tree', () => {
    it('lists every branch, indented where they part, and marks the one the chat is on', () => {
        const start = node('a', null, 'user', 'fix the\nbuild');
        const answer = node('b', 'a', 'assistant', 'Which one?');
        const left = node('c', 'b', 'user', 'the desktop app');
        const now = node('d', 'b', 'user', 'the site');
        start.children = [answer];
        answer.children = [left, now];
        expect(treeRows([start], 'd')).toEqual([
            { id: 'a', from: 'you', text: 'fix the build', depth: 0, current: true },
            { id: 'b', from: 'sedge', text: 'Which one?', depth: 0, current: true },
            { id: 'c', from: 'you', text: 'the desktop app', depth: 1, current: false },
            { id: 'd', from: 'you', text: 'the site', depth: 1, current: true },
        ]);
    });

    it('copes with a chat of thousands of messages', () => {
        const root = node('0', null, 'user', 'hi');
        let last = root;
        for (let i = 1; i < 20_000; i++) {
            const next = node(String(i), String(i - 1), i % 2 ? 'assistant' : 'user', 'x');
            last.children = [next];
            last = next;
        }
        expect(treeRows([root], last.entry.id)).toHaveLength(20_000);
    });
});
