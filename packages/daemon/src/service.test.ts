import { describe, expect, it } from 'vitest';
import { windowsLoginCommand, windowsLoginScript } from './service';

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
