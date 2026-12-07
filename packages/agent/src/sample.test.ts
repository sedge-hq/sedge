import { describe, expect, it } from 'vitest';
import { parseSample } from './triage';

describe('a sample event a model wrote for a Test run', () => {
    it('takes its text and fields, from a reply with a fence or words around it', () => {
        expect(
            parseSample(
                'Here you go:\n```json\n{"text": "Build failed on main", "details": {"status": "failed", "branch": "main"}}\n```',
            ),
        ).toEqual({ text: 'Build failed on main', details: { status: 'failed', branch: 'main' } });
    });

    it('gives fields that are not an object as none, and refuses a reply with no text', () => {
        expect(parseSample('{"text": "A new email", "details": ["x"]}')).toEqual({
            text: 'A new email',
            details: {},
        });
        expect(parseSample('{"details": {}}')).toBeUndefined();
        expect(parseSample('I cannot do that.')).toBeUndefined();
    });
});
