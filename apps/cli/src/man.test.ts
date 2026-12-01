import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { SedgeConfig, VERSION } from '@sedge-hq/core';
import { MANUAL_PAGES } from '@sedge-hq/core/manual';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerAccountTools } from './account-tools';
import { registerAgentTools } from './agent-tools';
import { registerConnectionTools } from './connection-tools';
import { manPage } from './man';
import { registerManualTool } from './manual-tool';

/** Runs the CLI as a user would, in a home of its own (or the one given). */
const sedgeIn = async (home: string, ...args: Array<string>) => {
    const proc = Bun.spawn(['bun', join(import.meta.dirname, 'main.ts'), ...args], {
        // HOME too: a refresh rewrites fish's completions under it.
        env: { ...process.env, SEDGE_HOME: home, HOME: home, NO_COLOR: '1' },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
    ]);
    return { out, err, code };
};

const sedge = async (...args: Array<string>) =>
    sedgeIn(await mkdtemp(join(tmpdir(), 'sedge-manual-')), ...args);

/** What a reader sees: roff's fonts and escapes taken out. */
const plain = (roff: string) =>
    roff
        .replace(/\\f[BIR]/g, '')
        .replace(/\\-/g, '-')
        .replace(/\\e/g, '\\');

describe('man sedge', () => {
    const page = manPage(MANUAL_PAGES, VERSION);

    it('has every command of the sedge command line', async () => {
        const main = await readFile(join(import.meta.dirname, 'main.ts'), 'utf8');
        const help = main.slice(main.indexOf('Usage'), main.indexOf('In the TUI'));
        const commands = [...help.matchAll(/^ {2}(sedge (?:\w+|-p))/gm)].map((m) => m[1]!);
        expect(commands.length).toBeGreaterThan(5);
        expect(page.startsWith('.TH SEDGE 1')).toBe(true);
        for (const command of commands) expect(plain(page), command).toContain(command);
    });

    it('has every setting, and every tool the TUI’s agent has', () => {
        const text = plain(page);
        for (const key of Object.keys(SedgeConfig.fields)) expect(text, key).toContain(key);
        for (const name of ['SEDGE_HOME', 'limits.dailyCost', 'sandbox.writable', 'config.json'])
            expect(text, name).toContain(name);
        const tools: Array<string> = [];
        const pi = {
            registerTool: (tool: { name: string }) => tools.push(tool.name),
        } as unknown as ExtensionAPI;
        const unused = () => Promise.reject(new Error('unused'));
        registerConnectionTools(pi, unused);
        registerAgentTools(pi, unused);
        registerAccountTools(pi, unused);
        registerManualTool(pi, unused);
        for (const tool of tools) expect(text, tool).toContain(tool);
    });

    it('is roff that man reads: no stray requests, nothing past ASCII', () => {
        const macros = /^\.(TH|SH|SS|PP|TP|IP|RS|RE|nf|fi|br|B)(\s|$)/;
        for (const line of page.split('\n')) {
            if (line.startsWith('.')) expect(line, line).toMatch(macros);
        }
        expect(page).toMatch(/^\p{ASCII}*$/u);
    });

    it('is brought up to date after an update, where the installer put it', async () => {
        const home = await mkdtemp(join(tmpdir(), 'sedge-manual-'));
        const file = join(home, 'share/man/man1/sedge.1');
        await mkdir(join(home, 'share/man/man1'), { recursive: true });
        await mkdir(join(home, 'completions'), { recursive: true });
        await writeFile(join(home, 'completions/.version'), '0.0.1');
        await writeFile(file, '.TH SEDGE 1 "" "sedge 0.0.1"\n');
        await sedgeIn(home, '--version');
        expect(await readFile(file, 'utf8')).toBe(page);
    }, 30_000);

    it('is what sedge prints, so the installer and an update write the same page', async () => {
        const { out, code } = await sedge('manual', '--roff');
        expect(code).toBe(0);
        expect(out).toBe(page);
    }, 30_000);
});

describe('sedge manual', () => {
    it('prints the parts that answer a question, best first', async () => {
        const { out, code } = await sedge('manual', 'too', 'many', 'events', 'from', 'a', 'signal');
        expect(code).toBe(0);
        expect(out).toContain('throttle');
        expect(out).toMatch(/channels-and-signals#|limits#/);
    }, 30_000);

    it('prints one part by its id, and says what to try when nothing matches', async () => {
        const { out } = await sedge('manual', 'configuration#environment-variables/sedge_home');
        expect(out).toContain('Use another folder than');
        const none = await sedge('manual', 'zzqxv');
        expect(none.code).toBe(1);
        expect(none.err).toContain('sedge manual');
    }, 30_000);
});
