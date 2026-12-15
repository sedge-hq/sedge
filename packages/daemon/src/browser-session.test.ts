import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { browserEnvironment, browserNamespace, changesBrowser } from './browser';

describe('the browser shared by a Sedge home', () => {
    it('shares one set of tabs in one home and keeps preview profiles separate', () => {
        const home = join('profiles', 'work');
        expect(browserNamespace(home)).toBe(browserNamespace(home + '/'));
        expect(browserNamespace(home)).not.toBe(browserNamespace('profiles/preview'));
        // A Windows path or a home containing spaces is not a valid session identifier.
        expect(browserNamespace('My Profile')).toMatch(/^[a-z0-9-]+$/);
    });
    it('does not inherit a terminal session, external profile, stream port or auto-connect', () => {
        const env = {
            PATH: 'bin',
            AGENT_BROWSER_CONFIG: 'other',
            AGENT_BROWSER_SESSION: 'test',
            AGENT_BROWSER_STATE: 'state',
            AGENT_BROWSER_STREAM_PORT: '2300',
            AGENT_BROWSER_STREAM_QUALITY: '75',
            AGENT_BROWSER_PROFILE: 'personal',
            AGENT_BROWSER_CDP: '9222',
            AGENT_BROWSER_AUTO_CONNECT: 'true',
        };
        expect(browserEnvironment(env)).toEqual({
            PATH: 'bin',
            AGENT_BROWSER_STREAM_QUALITY: '75',
        });
        expect(env.AGENT_BROWSER_PROFILE).toBe('personal');
    });
    it('keeps actions in this session without treating literal text as a global option', () => {
        for (const args of [
            ['connect', '9222'],
            ['open', '--profile', 'Default'],
            ['--session=work', 'close'],
            ['--auto-connect', 'snapshot'],
            ['close', '--all'],
            ['--namespace', 'work', 'session'],
        ])
            expect(changesBrowser(args)).toBe(true);
        for (const args of [
            ['open', 'example.com'],
            ['fill', '@e1', '--', '--profile'],
            ['tab', 'close'],
            ['close'],
            ['snapshot', '-i'],
        ])
            expect(changesBrowser(args)).toBe(false);
    });
});
