import { sedgePaths } from '@sedge-hq/core';
import { describe, expect, it } from 'vitest';
import {
    endedJobs,
    jobEnv,
    launchdPlist,
    servesHome,
    systemdUnit,
    windowsLoginCommand,
    windowsLoginScript,
} from './service';

describe('start at login on Windows', () => {
    const script = windowsLoginScript('C:\\Users\\Ada Lovelace\\.sedge', [
        'C:\\Users\\Ada Lovelace\\AppData\\Local\\Programs\\Sedge\\sedge\\sedge.exe',
        'start',
    ]);

    it('starts sedge hidden, quoting a path with spaces', () => {
        expect(script).toContain(
            'shell.Run """C:\\Users\\Ada Lovelace\\AppData\\Local\\Programs\\Sedge\\sedge\\sedge.exe"" ""start""", 0, False',
        );
    });

    it('starts it with its own sedge home', () => {
        expect(script).toContain(
            'shell.Environment("PROCESS")("SEDGE_HOME") = "C:\\Users\\Ada Lovelace\\.sedge"',
        );
    });

    it('keeps a quote in a path from ending the string', () => {
        expect(windowsLoginScript('C:\\a"b', ['x'])).toContain('= "C:\\a""b"');
    });

    it('runs the script through Windows Script Host, with no window', () => {
        expect(windowsLoginCommand('C:\\Users\\Ada\\.sedge\\start-at-login.vbs')).toMatch(
            /^"[^"]*\\System32\\wscript\.exe" \/\/B \/\/Nologo "C:\\Users\\Ada\\\.sedge\\start-at-login\.vbs"$/,
        );
    });
});

// sedge starts through its login service only when that service is this home's: a throwaway or
// second sedge must not start yours instead of itself.
describe("a login service's home", () => {
    const paths = { ...sedgePaths(), home: '/Users/ada/R&D/.sedge' };

    it('requests interactive response times only for a Mac service started by the app', () => {
        const app = launchdPlist(paths, true);
        expect(app).toContain('<key>ProcessType</key><string>Interactive</string>');
        expect(servesHome(app, paths.home)).toBe(true);
        expect(launchdPlist(paths)).not.toContain('ProcessType');
    });

    it.each([
        ['launchd', launchdPlist(paths)],
        ['systemd', systemdUnit(paths)],
    ])('is read from the file %s starts it from', (_, file) => {
        expect(servesHome(file, paths.home)).toBe(true);
        expect(servesHome(file, '/Users/ada/R&D/.sedge-dev')).toBe(false);
        expect(servesHome(file, '/Users/ada/R&D')).toBe(false);
        expect(servesHome('', paths.home)).toBe(false);
    });
});

// macOS: the desktop app's sedge is launchd's, so the app's Dock icon goes when the app quits.
describe('a job for one login', () => {
    it('has the environment sedge was started with, but not which app that was', () => {
        expect(
            jobEnv({
                PATH: '/usr/bin',
                SOME_API_KEY: 'a<b>&"c',
                LINES: 'one\ntwo',
                __CFBundleIdentifier: 'sh.sedge.desktop',
                XPC_SERVICE_NAME: 'application.sh.sedge.desktop.1',
                PROMPT: '\x1b[1m',
                GONE: undefined,
            }),
        ).toEqual({ PATH: '/usr/bin', SOME_API_KEY: 'a<b>&"c', LINES: 'one\ntwo' });
    });

    it("is cleared away once it has ended, and only this home's", () => {
        const list = [
            'PID\tStatus\tLabel',
            '-\t0\tdev.sedge.daemon.once.aaaa.1',
            '812\t0\tdev.sedge.daemon.once.aaaa.2',
            '-\t0\tdev.sedge.daemon.once.bbbb.1',
            '-\t0\tdev.sedge.daemon',
            '',
        ].join('\n');
        expect(endedJobs(list, 'dev.sedge.daemon.once.aaaa.')).toEqual([
            'dev.sedge.daemon.once.aaaa.1',
        ]);
    });
});
