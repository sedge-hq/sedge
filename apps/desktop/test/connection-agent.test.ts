import { describe, expect, it } from 'vitest';
import {
    connectRequest,
    emptyForm,
    formFrom,
    parseValue,
    updateRequest,
    validValueName,
    valueText,
} from '../src/connect-words';
import type { ConnectionInfo, KindInfo } from '../src/store';

const files: KindInfo = {
    name: 'files',
    type: 'signal',
    summary: 'Files in a folder',
    origin: '@sedge-hq/local',
    fields: [{ name: 'path', description: 'The folder to watch', secret: false, optional: false }],
};

describe('the agent that handles a connection', () => {
    it('is left out for sedge itself and named for one of its agents', () => {
        expect('agent' in connectRequest(files, emptyForm(files))).toBe(false);
        expect(connectRequest(files, { ...emptyForm(files), agent: 'ci' }).agent).toBe('ci');
    });

    it('changes on edit, and goes back to sedge as null', () => {
        const before: ConnectionInfo = {
            name: 'ci',
            kind: 'github-ci',
            type: 'signal',
            status: 'watching',
            running: true,
            instruction: null,
            agent: 'ci',
        };
        expect(formFrom(before).agent).toBe('ci');
        expect(updateRequest(before, { ...formFrom(before), agent: 'main' })).toEqual({
            name: 'ci',
            agent: null,
        });
        expect(updateRequest(before, formFrom(before))).toEqual({ name: 'ci' });
    });
});

describe('named values', () => {
    it('takes the names the daemon takes', () => {
        expect(validValueName('mode')).toBe(true);
        expect(validValueName('away_since-2')).toBe(true);
        expect(validValueName('2fast')).toBe(false);
        expect(validValueName('state.mode')).toBe(false);
    });

    it('reads a typed value as JSON when it is, else as text', () => {
        expect(parseValue('away')).toBe('away');
        expect(parseValue('3')).toBe(3);
        expect(parseValue('true')).toBe(true);
        expect(parseValue('{"beds": 4}')).toEqual({ beds: 4 });
        expect(valueText('away')).toBe('away');
        expect(valueText({ beds: 4 })).toBe('{"beds":4}');
    });
});
