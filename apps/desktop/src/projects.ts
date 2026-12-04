// Projects: a project is a folder. Its chats are pi sessions started in that folder (so its
// AGENTS.md, .pi/skills and .pi/prompts apply, as in the terminal), kept in a session folder of
// their own; a chat with no project runs in sedge's workspace. pi fixes a session's folder when it
// starts, so moving between folders restarts the chat process there (about a second).
import fs from 'fs/promises';
import { signal } from 'nsh';
import { config, sessionFolder } from './config';
import { baseName } from './paths';
import { Paths } from 'sedge-native';
import { run } from './run';
import { prefs, setPref } from './prefs';
import type { PiSession } from './pi';
import { front, sessions } from './sessions';
import { openChatTab, setOpener } from './tabs';

/** Where chats without a project run: sedge's workspace (the throwaway home's here). */
export const workspaceDir = config.workspace;
export const plainSessions = sessionFolder(config.workspace);

/** The folder the chat in front runs in; null for sedge's workspace. */
export const project = () => front().folder();

export const projectList = () => prefs().projects ?? [];
/** The folder's own name. */
export const folderName = (path: string) => baseName(path);
/** A project's name: the one you gave it, else its folder's. */
export const projectName = (path: string | null) =>
    path ? (prefs().projectInfo?.[path]?.name ?? folderName(path)) : 'No project';
export const projectInfo = (path: string) => prefs().projectInfo?.[path] ?? {};
export function setProjectInfo(
    path: string,
    info: { name?: string; emoji?: string; color?: string },
) {
    const all = { ...prefs().projectInfo };
    const next = { ...all[path], ...info };
    for (const k of Object.keys(next) as Array<keyof typeof next>) if (!next[k]) delete next[k];
    if (Object.keys(next).length) all[path] = next;
    else delete all[path];
    setPref('projectInfo', all);
}

/** Projects whose folder is gone (moved or deleted), checked when the list changes. */
export const missing = signal<Record<string, boolean>>({});
export async function checkMissing() {
    const gone: Record<string, boolean> = {};
    for (const p of projectList()) if (!(await isDir(p))) gone[p] = true;
    missing.set(gone);
}

/**
 * A project's folder moved: point the project at the new place, keeping its name, its chats (their
 * session folder is renamed and each session's folder rewritten) and its place in the list.
 */
export async function relocate(from: string, to: string) {
    const oldDir = sessionsFor(from);
    const newDir = sessionsFor(to);
    await fs.rename(oldDir, newDir).catch(() => undefined);
    for (const f of ((await fs.readdir(newDir).catch(() => [])) as string[]).filter((f) =>
        f.endsWith('.jsonl'),
    )) {
        const path = config.join(newDir, f);
        const lines = ((await fs.readFile(path, 'utf8')) as string).split('\n');
        const header = JSON.parse(lines[0]!) as Record<string, unknown>;
        header.cwd = to;
        lines[0] = JSON.stringify(header);
        await fs.writeFile(path, lines.join('\n'));
    }
    const info = prefs().projectInfo?.[from];
    setPref(
        'projects',
        projectList().map((p) => (p === from ? to : p)),
    );
    if (info) setProjectInfo(to, info);
    setProjectInfo(from, { name: '', emoji: '', color: '' });
    for (const chat of sessions()) if (chat.folder() === from) chat.folder.set(to);
    await checkMissing();
}
/** A project's session folder, named as pi names its own per-folder session folders. */
/** The session folder for chats in `path` (null: sedge's workspace), where pi keeps its own. */
export const sessionsFor = (path: string | null) => sessionFolder(path ?? config.workspace);

/** A command's output: `args[0]` run with the rest, in `cwd`, with the app's sedge environment. */
export async function sh(args: string[], cwd?: string, timeoutMs = 8000) {
    return run(args[0]!, args.slice(1), { cwd: cwd ?? config.appData, env: config.env, timeoutMs });
}

export async function isDir(path: string) {
    return Paths.isDir(path);
}

export function addProject(path: string) {
    const clean = path.replace(/[/\\]+$/, '');
    setPref('projects', [clean, ...projectList().filter((p) => p !== clean)].slice(0, 20));
    void fs.mkdir(sessionsFor(clean), { recursive: true }).catch(() => undefined);
}

export function removeProject(path: string) {
    setPref(
        'projects',
        projectList().filter((p) => p !== path),
    );
}

/**
 * The system's folder chooser (NSH's picker chooses files only): AppleScript's on macOS, the
 * folder browser through PowerShell on Windows, zenity on Linux. Null when cancelled or there's none.
 */
export async function chooseFolder(prompt = 'Open a folder as a project'): Promise<string | null> {
    const quoted = prompt.replace(/["'`$]/g, '');
    const command =
        config.os === 'macos'
            ? ['osascript', '-e', `POSIX path of (choose folder with prompt "${quoted}")`]
            : config.os === 'windows'
              ? [
                    'powershell',
                    '-NoProfile',
                    '-STA',
                    '-Command',
                    `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '${quoted}'; $d.ShowNewFolderButton = $true; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`,
                ]
              : ['zenity', '--file-selection', '--directory', `--title=${quoted}`];
    const r = await sh(command, undefined, 300_000).catch(() => null);
    const path = r && r.code === 0 ? r.stdout.trim() : '';
    return path ? path.replace(/(?<=.)[/\\]+$/, '') : null;
}

export async function chooseFile(dir: string, prompt = 'Mention a file'): Promise<string | null> {
    if (config.os !== 'macos') return null;
    const r = await sh(
        [
            'osascript',
            '-e',
            `POSIX path of (choose file with prompt "${prompt}" default location POSIX file "${dir.replace(/"/g, '')}")`,
        ],
        undefined,
        300_000,
    ).catch(() => null);
    return r && r.code === 0 ? r.stdout.trim() : null;
}

/**
 * A chat in `folder` (null: sedge's workspace), in a tab: the one `session` is open in already, else
 * one of its own. Without a session it's a new chat.
 */
export const openIn = (folder: string | null, session?: string) => openChatTab(folder, session);

/** Has a chat's process run in `folder`, on a saved session or empty. */
async function openInto(chat: PiSession, folder: string | null, session?: string) {
    if (session && folder === chat.folder() && chat.state() === 'ready') {
        chat.opening.set(true);
        return chat.openSession(session).finally(() => chat.opening.set(false));
    }
    const dir = sessionsFor(folder);
    chat.folder.set(folder);
    await fs.mkdir(dir, { recursive: true }).catch(() => undefined);
    if (!folder) await sh(['mkdir', '-p', workspaceDir]).catch(() => undefined);
    await chat.relaunch(folder ?? workspaceDir, dir, session);
}
setOpener((chat, folder, session) =>
    openInto(chat, folder, session).catch((e) =>
        chat.fail(session ? 'open that chat' : 'start a new chat', e),
    ),
);

/**
 * Moves a chat to another folder: pi keeps a session's folder in its header, so the header is
 * rewritten and the file moves to that folder's session folder. Returns the new path.
 */
export async function moveChat(path: string, to: string | null): Promise<string> {
    const text = (await fs.readFile(path, 'utf8')) as string;
    const lines = text.split('\n');
    const header = JSON.parse(lines[0]!) as Record<string, unknown>;
    header.cwd = to ?? workspaceDir;
    lines[0] = JSON.stringify(header);
    const dir = sessionsFor(to);
    await fs.mkdir(dir, { recursive: true });
    const next = config.join(dir, baseName(path));
    await fs.writeFile(next, lines.join('\n'));
    await fs.unlink(path);
    return next;
}
