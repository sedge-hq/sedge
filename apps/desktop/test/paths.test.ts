import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Base, manifest } from '../scripts/manifest';
import { appPaths, baseName, granted, joinFor, writtenPaths } from '../src/paths';

const here = join(import.meta.dirname, '..');
const base = (await Bun.file(join(here, 'nsh.base.json')).json()) as Base;

// A release, as packaging builds it (scripts/configure.ts release).
const release = manifest(base, 'release', { version: '1.0.0' }).manifest.capabilities.fs;

// What NSH's `${dataDir}` and `${homeDir}` are on each desktop, and a project folder there.
const hosts = [
    {
        os: 'windows',
        homeDir: 'C:\\Users\\Ada',
        dataDir: 'C:\\Users\\Ada\\AppData\\Roaming\\sh.sedge.desktop',
        project: 'D:\\code\\site',
    },
    {
        os: 'linux',
        homeDir: '/home/ada',
        dataDir: '/home/ada/.local/share/sh.sedge.desktop',
        project: '/home/ada/code/site',
    },
    {
        os: 'macos',
        homeDir: '/Users/ada',
        dataDir: '/Users/ada/Library/Application Support/sh.sedge.desktop',
        project: '/Users/ada/code/site',
    },
] as const;

describe('where a release writes', () => {
    for (const host of hosts) {
        // config.ts, for a release on this host: the app's folder is NSH's data directory.
        const paths = appPaths({
            os: host.os,
            home: host.homeDir,
            appData: host.dataDir,
            sedgeHome: joinFor(host.os)(host.homeDir, '.sedge'),
            agentDir: joinFor(host.os)(host.homeDir, '.pi', 'agent'),
        });

        it(`grants every path the app writes on ${host.os}`, () => {
            const refused = writtenPaths(paths, host.project).filter(
                (path) => !granted(path, release.write, host),
            );
            expect(refused).toEqual([]);
        });

        it(`lets the app read back what it writes on ${host.os}`, () => {
            const refused = writtenPaths(paths, host.project).filter(
                (path) => !granted(path, release.read, host),
            );
            expect(refused).toEqual([]);
        });
    }

    it('keeps the app’s files in its data directory, with Windows separators', () => {
        const paths = appPaths({
            os: 'windows',
            home: 'C:\\Users\\Ada',
            appData: 'C:\\Users\\Ada\\AppData\\Roaming\\sh.sedge.desktop',
            sedgeHome: 'C:\\Users\\Ada\\.sedge',
            agentDir: 'C:\\Users\\Ada\\.pi\\agent',
        });
        expect(paths.files.prefs).toBe(
            'C:\\Users\\Ada\\AppData\\Roaming\\sh.sedge.desktop\\.prefs.json',
        );
        expect(paths.join(paths.memory, 'agents', 'helper', 'notes/today.md')).toBe(
            'C:\\Users\\Ada\\.sedge\\memory\\agents\\helper\\notes\\today.md',
        );
    });

    it('grants nothing more than the data directory, ~/.sedge/memory and pi’s sessions', () => {
        expect(release.write.toSorted()).toEqual(
            ['${dataDir}', '${homeDir}/.sedge/memory', '${homeDir}/.pi/agent/sessions'].toSorted(),
        );
    });
});

// A dev build is configured on the machine it runs on, so it's checked in this system's own form
// (on Windows: %TEMP%\sedge-nsh, with backslashes).
describe('where a dev build writes', () => {
    const os =
        process.platform === 'win32'
            ? 'windows'
            : process.platform === 'darwin'
              ? 'macos'
              : 'linux';
    const dev = manifest(base, 'dev', { version: '1.0.0' });
    const home = dev.dev!.home;
    const joinHere = joinFor(os);
    const userHome = homedir();
    const paths = appPaths({
        os,
        home: userHome,
        appData: dev.dev!.appData,
        sedgeHome: home,
        agentDir: joinHere(home, 'pi-agent'),
    });
    const host = { os, homeDir: userHome, dataDir: joinHere(userHome, 'unused') };
    const fs = dev.manifest.capabilities.fs;

    it('grants every path the app writes, all in the throwaway home', () => {
        const written = writtenPaths(paths, joinHere(userHome, 'code', 'site'));
        expect(written.filter((path) => !granted(path, fs.write, host))).toEqual([]);
        expect(fs.write.every((grant) => grant.startsWith(home))).toBe(true);
    });

    it('has an app id of its own, never an installed Sedge’s', () => {
        expect(dev.manifest.id).toBe('sh.sedge.desktop.dev');
        expect(manifest(base, 'release', { version: '1.0.0' }).manifest.id).toBe(
            'sh.sedge.desktop',
        );
    });
});

describe('checking a path against the grants', () => {
    const host = {
        os: 'windows',
        homeDir: 'C:\\Users\\Ada',
        dataDir: 'C:\\Users\\Ada\\AppData\\Roaming\\sh.sedge.desktop',
    } as const;

    it('refuses the path the 0.1 build wrote its prefs to', () => {
        expect(
            granted('C:\\Users\\Ada\\AppData\\Roaming\\Sedge/.prefs.json', release.write, host),
        ).toBe(false);
        expect(
            granted('C:\\Users\\Ada\\AppData\\Roaming\\Sedge\\.prefs.json', release.write, host),
        ).toBe(false);
    });

    it('refuses a mixed-separator path even inside the data directory', () => {
        expect(granted(`${host.dataDir}/.prefs.json`, release.write, host)).toBe(false);
    });

    it('refuses a sibling whose name starts like a granted folder', () => {
        expect(granted('C:\\Users\\Ada\\.sedge\\memory-old\\x.md', release.write, host)).toBe(
            false,
        );
    });
});

describe('path parts', () => {
    it('names a Windows session file by its own name', () => {
        expect(baseName('C:\\Users\\Ada\\.pi\\agent\\sessions\\--x--\\chat.jsonl')).toBe(
            'chat.jsonl',
        );
        expect(baseName('/home/ada/code/site/')).toBe('site');
    });
});
