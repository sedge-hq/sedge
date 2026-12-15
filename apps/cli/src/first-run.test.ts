import { Terminal } from '@xterm/headless';
import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';
import { starterChoices } from '@sedge-hq/core';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approvalChoices, setupModels } from './first-run';
import { choiceList } from './terminal-choices';

const theme = {
    fg: (_color: string, text: string) => text,
    bold: (text: string) => text,
} as Theme;
const enter = '\r';
const right = '\x1b[C';
const left = '\x1b[D';
const up = '\x1b[A';

describe('getting started in the terminal', () => {
    it('offers local chat only with a usable recommendation or a model already here', () => {
        const start = setupModels(undefined, false, undefined).map((c) => c.value);
        expect(start).toEqual(['oauth', 'api_key', 'next']);
        const returning = setupModels('Draft Helper', true, 'Best fit here · 3 GB');
        expect(returning[0]?.label).toContain('Draft Helper');
        expect(returning.find((c) => c.value === 'local')?.detail).toContain('3 GB');
        expect(returning.some((c) => c.value === 'model')).toBe(true);
    });

    it('shows a late recommendation without moving the highlight off Choose later', () => {
        let local: string | undefined;
        let picked: string | undefined;
        const list = choiceList(
            'Choose a model',
            () => setupModels(undefined, false, local),
            (value) => {
                picked = value;
            },
        );
        list.render(theme, 80, 24);
        list.input(up);
        local = '5 GB';
        expect(list.render(theme, 80, 24).join(' ')).toContain('Chat on this computer');
        list.input(enter);
        expect(picked).toBe('next');
    });

    it('keeps approval changes private to the menu until Continue, with independent defaults', () => {
        const seen: unknown[] = [];
        const defaults = { chat: 'ask', mode: 'ask' } as const;
        const menu = () => approvalChoices(defaults, (value) => seen.push(value));
        const first = menu();
        first.input(left);
        first.input(enter);
        first.input(right);
        expect(seen).toHaveLength(0);
        first.input('\x1b');
        expect(seen).toEqual([undefined]);
        const next = menu();
        for (const key of [right, enter, left, enter, enter]) next.input(key);
        expect(seen[1]).toEqual({ chat: 'auto', mode: 'yolo' });
    });

    it('keeps every starter reachable on a small terminal and filters by category and title', () => {
        const ideas = starterChoices().map(({ kind, title, detail, prompt }) => ({
            group: kind,
            label: title,
            value: prompt,
            detail,
        }));
        let selected: string | undefined;
        const menu = choiceList(
            'Ideas to try',
            ideas,
            (value) => {
                selected = value;
            },
            true,
        );
        const visible = () => menu.render(theme, 44, 16);
        expect(visible().join(' ')).toContain(`of ${ideas.length}`);
        menu.input(right);
        const page = visible();
        expect(page.some((s) => s.includes(ideas[0]!.label))).toBe(false);
        expect(page.every((s) => visibleWidth(s) <= 44)).toBe(true);
        expect(page.length).toBeLessThanOrEqual(16);
        menu.input('no such idea');
        menu.input(enter);
        expect(selected).toBeUndefined();
        menu.input('\x15');
        menu.input('app habit');
        expect(visible().join(' ')).toContain('Habit tracker');
        menu.input(enter);
        expect(selected).toContain('heatmap');
    });
});

// Start the real daemon *after* the first UI paint. When a fast TUI built the shared
// connection before the socket existed, every tool in that chat stayed offline.
it.skipIf(process.platform === 'win32')(
    'opens setup before the daemon is ready, then saves choices and keeps a draft',
    async () => {
        const home = await mkdtemp(join(tmpdir(), 'sedge-first-'));
        const agent = join(home, '.pi/agent');
        const env = {
            HOME: home,
            PATH: process.env.PATH,
            TERM: 'xterm-256color',
            LANG: 'en_US.UTF-8',
            SHELL: '/bin/sh',
            USER: 'demo',
            SEDGE_HOME: home,
            SEDGE_AGENT_DIR: agent,
            PI_CODING_AGENT_DIR: agent,
            SEDGE_CODING_AGENT_DIR: agent,
            PI_OFFLINE: '1',
            SEDGE_NO_UPDATE: '1',
            SEDGE_SECRET_STORE: 'file',
        };
        const command = [process.execPath, join(import.meta.dirname, 'main.ts')];
        const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
        // A frame can be repainted between polls. Keep the startup output too.
        let startup = '';
        const decoder = new TextDecoder();
        const tui = Bun.spawn(command, {
            cwd: home,
            env: { ...env, SEDGE_NO_AUTOSTART: '1' },
            terminal: {
                cols: 80,
                rows: 24,
                data: (_tty, data) => {
                    startup += decoder.decode(data, { stream: true });
                    term.write(data);
                },
            },
        });
        const type = (keys: string) => tui.terminal!.write(keys);
        term.onData(type);
        const screen = () => {
            const buffer = term.buffer.active;
            return Array.from(
                { length: term.rows },
                (_, y) => buffer.getLine(y + buffer.viewportY)?.translateToString(true) ?? '',
            ).join('\n');
        };
        const see = async (text: string, timeout = 15000) =>
            expect.poll(screen, { timeout, interval: 50 }).toContain(text);
        let daemon: ReturnType<typeof Bun.spawn> | undefined;
        try {
            // The source process compiles pi on a cold machine. Keep the daemon
            // absent until the menu opens, regardless of how long compilation takes.
            await see('Enter get started', 45000);
            expect(startup).not.toContain('0.0%/0');
            await see('Choose a model to start');
            // Search works before setup. Enter must keep the whole query even when
            // the first result is a connector we could offer to install directly.
            type('/connectors team chat');
            await see('/connectors team chat');
            await Bun.sleep(250);
            type(enter);
            // A PTY read can end just after the heading. Wait for the whole result
            // in a single frame, still with the daemon offline.
            await expect
                .poll(screen, { timeout: 15000, interval: 50 })
                .toMatch(/Choose a connector[\s\S]*Telegram posts[\s\S]*Slack channel/);
            type('\x1b');
            await expect.poll(screen).not.toContain('Choose a connector');
            type(enter);
            await see('1 of 3');
            daemon = Bun.spawn([...command, 'start', '--foreground'], {
                env,
                cwd: home,
                stdout: 'ignore',
                stderr: 'ignore',
            });
            type(up);
            await see('› Choose later');
            type(enter);
            await see('2 of 3');
            type(right);
            await expect.poll(screen).toMatch(/New chats +\[Ask first\]/);
            type(enter);
            await see('› Background work');
            type(enter);
            await see('› Continue');
            type(enter);
            await see('3 of 3');
            const { permissions } = JSON.parse(await readFile(join(home, 'config.json'), 'utf8'));
            expect(permissions).toEqual({ chat: 'ask' });
            type(enter);
            await see('Help me plan my day');
            type(enter);
            await see('1 of 3');
            type('\x1b');
            await see('Help me plan my day');
            expect(screen()).not.toContain('daemon offline');
        } finally {
            tui.kill();
            daemon?.kill();
            await Promise.all([tui.exited, daemon?.exited]);
            tui.terminal?.close();
            term.dispose();
            await rm(home, { recursive: true, force: true });
        }
    },
    60000,
);
