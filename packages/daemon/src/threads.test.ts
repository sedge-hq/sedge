import { describe, expect, it } from 'vitest';
import { postable } from './threads';

describe('posting into a conversation', () => {
    it("takes the daemon's conversations of agents that exist, and nothing else", () => {
        for (const thread of [
            'main',
            'agent:ci',
            'main#signal:clock',
            'main#signal:cams#event:3f2a',
            'main#sub:1a2b3c4d',
            'agent:ci#sub:9f',
        ])
            expect(postable(thread, ['ci']), thread).toBe(true);
        for (const thread of [
            'cli:/Users/me/repo',
            'dream',
            'agent:ghost',
            'main#signal:',
            'main; rm -rf',
            'agent:ci#sub:',
        ])
            expect(postable(thread, ['ci']), thread).toBe(false);
    });
});
