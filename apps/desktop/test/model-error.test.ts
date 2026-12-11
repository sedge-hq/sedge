import { describe, expect, it } from 'vitest';
import { modelError } from '../src/model-error';

describe("a provider's error in the chat", () => {
    it("shows the provider's own sentence, not the raw response", () => {
        expect(
            modelError(
                '400 {"type":"error","error":{"type":"invalid_request_error","message":"You\'re out of extra usage. Add more at claude.ai/settings/usage and keep going."},"request_id":"req_1"}',
            ),
        ).toBe("You're out of extra usage. Add more at claude.ai/settings/usage and keep going.");
        expect(modelError('429 {"error":"Rate limit reached"}')).toBe('Rate limit reached');
    });

    it('keeps an error that is plain text as it came, and nothing for none', () => {
        expect(modelError('fetch failed: ECONNREFUSED')).toBe('fetch failed: ECONNREFUSED');
        expect(modelError('  ')).toBeUndefined();
        expect(modelError(undefined)).toBeUndefined();
    });
});
