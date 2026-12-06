import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, normalize, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';

/**
 * Skills: folders with a SKILL.md (frontmatter `name` and `description`, then instructions) that
 * the agent reads when a task calls for one. They're installed into pi's skills folder, which the
 * TUI, the app's chats and the daemon all read, without node, npm or git: a repository comes down
 * as one archive from GitHub, and its skills are found the way skills.sh's `npx skills add` finds
 * them. Each installed skill keeps a note of where it came from (`.sedge-skill.json`), to update it.
 */

/** Where a skill comes from: a GitHub repository, at a ref, maybe one skill of it. */
export interface SkillSource {
    readonly owner: string;
    readonly repo: string;
    /** A branch, tag or commit; the default branch when left out. */
    readonly ref?: string | undefined;
    /** One skill of the repository, by its name or its folder's; all of them when left out. */
    readonly skill?: string | undefined;
    /** A folder in the repository to look in (a GitHub URL's `/tree/<ref>/<path>`). */
    readonly path?: string | undefined;
}

const NAME = /^[A-Za-z0-9][\w.-]*$/;

/**
 * What you typed or pasted, as a source: `owner/repo`, `owner/repo@ref`, skills.sh's
 * `owner/repo/skill`, `owner/repo@skill`, or a GitHub URL (`…/tree/<ref>/<path>`). Undefined for
 * anything else.
 */
export const parseSkillSource = (text: string): SkillSource | undefined => {
    const t = text
        .trim()
        .replace(/^(npx\s+)?skills\s+add\s+/, '')
        .replace(/\.git$/, '');
    const url =
        /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/#?]+)(?:\/tree\/([^/]+)(?:\/(.+?))?)?\/?$/.exec(
            t,
        );
    if (url) {
        const [, owner, repo, ref, path] = url;
        if (!NAME.test(owner!) || !NAME.test(repo!)) return undefined;
        return { owner: owner!, repo: repo!, ...(ref ? { ref } : {}), ...(path ? { path } : {}) };
    }
    const short = /^([^/@\s]+)\/([^/@\s]+)(?:\/([^/@\s]+))?(?:@([^\s]+))?$/.exec(t);
    if (!short) return undefined;
    const [, owner, repo, skill, at] = short;
    if (!NAME.test(owner!) || !NAME.test(repo!)) return undefined;
    // `@` names a version (v1.2.3, a branch or a commit) or, as skills.sh writes it, a skill.
    const atRef = at && /^(v?\d|[0-9a-f]{7,40}$|main$|master$|refs\/)/.test(at);
    return {
        owner: owner!,
        repo: repo!,
        ...(skill ? { skill } : at && !atRef ? { skill: at } : {}),
        ...(atRef ? { ref: at } : {}),
    };
};

/** A source written the short way: `owner/repo[/skill][@ref]`. */
export const sourceText = (s: SkillSource) =>
    `${s.owner}/${s.repo}${s.skill ? `/${s.skill}` : ''}${s.ref ? `@${s.ref}` : ''}`;

// ── Getting a repository ───────────────────────────────────────────────────────────────────────

/** Past these a repository is refused: skills are small. */
const MAX_DOWNLOAD = 50 * 1024 * 1024;
const MAX_FILES = 5000;
const SKIP = /(^|\/)(\.git|node_modules|__pycache__|__pypackages__)(\/|$)|(^|\/)\._[^/]*$/;

/** The files of a gzipped tar, by path, without the archive's top folder (`repo-<sha>/`). */
export const untar = (gz: Uint8Array): Map<string, Uint8Array> => {
    const tar = gunzipSync(gz);
    const files = new Map<string, Uint8Array>();
    const text = (from: number, length: number) =>
        new TextDecoder().decode(tar.subarray(from, from + length)).replace(/\0.*$/s, '');
    let at = 0;
    let longName: string | undefined;
    while (at + 512 <= tar.length) {
        const header = tar.subarray(at, at + 512);
        if (header.every((b) => b === 0)) break;
        const size = Number.parseInt(text(at + 124, 12).trim() || '0', 8);
        const type = String.fromCharCode(header[156]!);
        const prefix = text(at + 345, 155);
        let name = longName ?? (prefix ? `${prefix}/${text(at, 100)}` : text(at, 100));
        longName = undefined;
        const body = tar.subarray(at + 512, at + 512 + size);
        if (type === 'x' || type === 'L') {
            // A pax header's `path=` or GNU's long name: for the entry that follows.
            const value =
                type === 'L'
                    ? new TextDecoder().decode(body).replace(/\0.*$/s, '')
                    : /(?:^|\n)\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(body))?.[1];
            if (value) longName = value;
        } else if (type === '0' || type === '\0') {
            name = name.split('/').slice(1).join('/');
            if (name && !SKIP.test(name)) {
                files.set(name, body.slice());
                if (files.size > MAX_FILES) throw new Error(`It has more than ${MAX_FILES} files.`);
            }
        }
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
};

/** A repository's files, from GitHub's archive of it (one download, no API calls). */
export const fetchRepository = async (
    source: SkillSource,
    fetcher: typeof fetch = fetch,
): Promise<Map<string, Uint8Array>> => {
    const url = `https://codeload.github.com/${source.owner}/${source.repo}/tar.gz/${encodeURIComponent(source.ref ?? 'HEAD')}`;
    const response = await fetcher(url);
    if (response.status === 404)
        throw new Error(
            `GitHub has no ${source.owner}/${source.repo}${source.ref ? ` at ${source.ref}` : ''} (or it's private).`,
        );
    if (!response.ok)
        throw new Error(`GitHub said ${response.status} for ${source.owner}/${source.repo}.`);
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.length > MAX_DOWNLOAD) throw new Error('The repository is too big to be a skill.');
    return untar(body);
};

// ── Finding skills in it ───────────────────────────────────────────────────────────────────────

/** A SKILL.md's frontmatter: `name`, `description`, and whether it's internal. */
export const frontmatter = (text: string) => {
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    const fields: Record<string, string> = {};
    let internal = false;
    if (match) {
        const lines = match[1]!.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const line = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]!);
            if (!line) {
                if (/^\s+internal:\s*("?true"?|"?1"?)\s*$/.test(lines[i]!)) internal = true;
                continue;
            }
            let value = line[2]!.trim();
            // A folded or literal block: the indented lines under it.
            if (value === '>' || value === '|' || value === '>-' || value === '|-') {
                const block: Array<string> = [];
                while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!))
                    block.push(lines[++i]!.trim());
                value = block.join(value.startsWith('>') ? ' ' : '\n');
            }
            // A quoted value: its quotes off, and a double-quoted one's escapes undone.
            const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
            fields[line[1]!] = !quoted
                ? value
                : quoted[1] === '"'
                  ? quoted[2]!.replace(/\\(["\\nt])/g, (_, c: string) =>
                        c === 'n' ? '\n' : c === 't' ? '\t' : c,
                    )
                  : quoted[2]!.replace(/''/g, "'");
        }
    }
    return { name: fields.name, description: fields.description, internal };
};

/** A skill found in a repository: its name, what it's for, its folder, and its files. */
export interface FoundSkill {
    readonly name: string;
    readonly description: string;
    /** Its folder in the repository (`skills/pdf`), or `` for the root. */
    readonly folder: string;
    readonly files: ReadonlyMap<string, Uint8Array>;
    readonly internal: boolean;
}

/** Folders skills are looked for in, as skills.sh looks: then everywhere, when none has one. */
const CONTAINERS = [
    'skills',
    'skills/.curated',
    'skills/.experimental',
    'skills/.system',
    '.agents/skills',
    '.claude/skills',
    '.pi/skills',
    '.codex/skills',
    '.cursor/skills',
    '.github/skills',
];

/** The skills in a repository's files, by skills.sh's rules; `under` narrows to one folder. */
export const findSkills = (
    files: ReadonlyMap<string, Uint8Array>,
    under?: string,
): ReadonlyArray<FoundSkill> => {
    const base = under ? `${under.replace(/^\/|\/$/g, '')}/` : '';
    const paths = [...files.keys()].filter((p) => p.startsWith(base));
    const skillFiles = paths.filter((p) => p === `${base}SKILL.md` || p.endsWith('/SKILL.md'));
    const depthOk = (p: string, container: string) => {
        const rest = p.slice(container.length + 1).split('/');
        return rest.length >= 2 && rest.length <= 4;
    };
    let chosen: Array<string>;
    if (skillFiles.includes(`${base}SKILL.md`)) chosen = [`${base}SKILL.md`];
    else {
        chosen = skillFiles.filter((p) =>
            CONTAINERS.some(
                (c) => p.startsWith(`${base}${c}/`) && depthOk(p.slice(base.length), c),
            ),
        );
        if (chosen.length === 0) chosen = skillFiles;
    }
    const found: Array<FoundSkill> = [];
    const names = new Set<string>();
    for (const path of chosen.sort()) {
        const folder = dirname(path) === '.' ? '' : dirname(path);
        const meta = frontmatter(new TextDecoder().decode(files.get(path)!));
        const name = meta.name ?? (folder.split('/').pop() || 'skill');
        // Two folders with one name: the first found wins, as skills.sh has it.
        if (names.has(name)) continue;
        names.add(name);
        const prefix = folder ? `${folder}/` : '';
        const own = new Map<string, Uint8Array>();
        for (const [p, data] of files) {
            if (!p.startsWith(prefix)) continue;
            // A skill owns its folder, not another skill's folder inside it.
            const inner = chosen.some(
                (c) =>
                    c !== path &&
                    dirname(c) !== folder &&
                    p.startsWith(`${dirname(c)}/`) &&
                    dirname(c).startsWith(prefix),
            );
            if (inner) continue;
            own.set(p.slice(prefix.length), data);
        }
        found.push({
            name,
            description: meta.description ?? '',
            folder,
            files: own,
            internal: meta.internal,
        });
    }
    return found;
};

// ── Installing ─────────────────────────────────────────────────────────────────────────────────

/** Where a skill came from, kept in its folder to update it and to show it. */
export interface SkillNote {
    readonly source: string;
    readonly folder: string;
    readonly hash: string;
    readonly installedAt: number;
}
const NOTE = '.sedge-skill.json';

const isText = (data: Uint8Array) => {
    if (data.includes(0)) return false;
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(data);
        return true;
    } catch {
        return false;
    }
};

/**
 * A skill folder's hash, as skills.sh computes it: every file but metadata.json (and this note),
 * by path in byte order, text with LF line ends, each as `path\0length\0content`, in one SHA-256.
 */
export const skillHash = (files: ReadonlyMap<string, Uint8Array>) => {
    const hash = createHash('sha256');
    const paths = [...files.keys()]
        .filter((p) => !/(^|\/)metadata\.json$/.test(p) && p !== NOTE && !SKIP.test(p))
        .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    for (const path of paths) {
        let data = files.get(path)!;
        if (isText(data))
            data = new TextEncoder().encode(new TextDecoder().decode(data).replace(/\r\n/g, '\n'));
        hash.update(path);
        hash.update('\0');
        hash.update(String(data.length));
        hash.update('\0');
        hash.update(data);
    }
    return hash.digest('hex');
};

/** A skill's folder name: its name, lowercased, with dashes. */
export const skillFolderName = (name: string) =>
    name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'skill';

/** Writes a skill into `skillsDir/<name>`, replacing what was there; it says where. */
export const installSkill = async (
    skillsDir: string,
    skill: FoundSkill,
    source: SkillSource,
): Promise<string> => {
    const folder = join(skillsDir, skillFolderName(skill.name));
    const staging = `${folder}.installing`;
    await rm(staging, { recursive: true, force: true });
    for (const [path, data] of skill.files) {
        const to = normalize(join(staging, path));
        // Nothing outside the skill's own folder.
        if (relative(staging, to).startsWith('..')) continue;
        await mkdir(dirname(to), { recursive: true });
        await writeFile(to, data);
    }
    const note: SkillNote = {
        source: sourceText({ ...source, skill: skill.name }),
        folder: skill.folder,
        hash: skillHash(skill.files),
        installedAt: Date.now(),
    };
    await writeFile(join(staging, NOTE), `${JSON.stringify(note, null, 2)}\n`);
    await rm(folder, { recursive: true, force: true });
    await rename(staging, folder);
    return folder;
};

/** A skill that's installed: its name, what it's for, and where it came from if sedge put it there. */
export interface InstalledSkill {
    readonly name: string;
    readonly description: string;
    readonly folder: string;
    readonly note?: SkillNote | undefined;
}

/** The skills in `skillsDir`: every folder with a SKILL.md. */
export const installedSkills = async (
    skillsDir: string,
): Promise<ReadonlyArray<InstalledSkill>> => {
    const entries = await readdir(skillsDir).catch(() => [] as Array<string>);
    const skills: Array<InstalledSkill> = [];
    for (const entry of entries.sort()) {
        const folder = join(skillsDir, entry);
        if (
            entry.endsWith('.installing') ||
            !(await stat(folder).catch(() => undefined))?.isDirectory()
        )
            continue;
        const md = await readFile(join(folder, 'SKILL.md'), 'utf8').catch(() => undefined);
        if (md === undefined) continue;
        const meta = frontmatter(md);
        const note = await readFile(join(folder, NOTE), 'utf8')
            .then((t) => JSON.parse(t) as SkillNote)
            .catch(() => undefined);
        skills.push({
            name: meta.name ?? entry,
            description: meta.description ?? '',
            folder,
            ...(note ? { note } : {}),
        });
    }
    return skills;
};

/** Removes an installed skill's folder; false when there's no such skill. */
export const removeSkill = async (skillsDir: string, name: string) => {
    const skill = (await installedSkills(skillsDir)).find(
        (s) => s.name === name || s.folder.endsWith(`/${skillFolderName(name)}`),
    );
    if (!skill) return false;
    await rm(skill.folder, { recursive: true, force: true });
    return true;
};

// ── Finding skills to install ──────────────────────────────────────────────────────────────────

/** A skill on skills.sh: install it with `source/skill` (its `id`). */
export interface DirectorySkill {
    readonly id: string;
    readonly source: string;
    readonly skill: string;
    readonly name: string;
    readonly installs: number;
}

/**
 * Skills on skills.sh for `query` (two letters or more), as it ranks them: the search its
 * website uses. Nothing about you goes with it but the words.
 */
export const searchSkills = async (
    query: string,
    fetcher: typeof fetch = fetch,
): Promise<ReadonlyArray<DirectorySkill>> => {
    const q = query.trim();
    if (q.length < 2) return [];
    const response = await fetcher(`https://skills.sh/api/search?q=${encodeURIComponent(q)}`, {
        headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`skills.sh said ${response.status}.`);
    const body = (await response.json()) as {
        skills?: Array<{
            id?: string;
            source?: string;
            skillId?: string;
            name?: string;
            installs?: number;
        }>;
    };
    return (body.skills ?? [])
        .filter((s) => s.source && s.skillId)
        .map((s) => ({
            id: s.id ?? `${s.source}/${s.skillId}`,
            source: s.source!,
            skill: s.skillId!,
            name: s.name ?? s.skillId!,
            installs: s.installs ?? 0,
        }));
};

/**
 * The skills a source offers, fetched and found, without installing anything: to show what would
 * be installed (its SKILL.md, its files) and ask first. Internal ones only when named.
 */
export const previewSkills = async (
    source: SkillSource,
    fetcher: typeof fetch = fetch,
): Promise<ReadonlyArray<FoundSkill>> => {
    const files = await fetchRepository(source, fetcher);
    const all = findSkills(files, source.path);
    if (!source.skill) return all.filter((s) => !s.internal);
    const wanted = source.skill.toLowerCase();
    const one = all.filter(
        (s) =>
            s.name.toLowerCase() === wanted || s.folder.split('/').pop()?.toLowerCase() === wanted,
    );
    if (one.length === 0)
        throw new Error(
            `${source.owner}/${source.repo} has no skill called ${source.skill}${all.length ? ` (it has: ${all.map((s) => s.name).join(', ')})` : ''}.`,
        );
    return one;
};

/** A skill's SKILL.md, as text: what the agent will read. */
export const skillText = (skill: FoundSkill) =>
    new TextDecoder().decode(skill.files.get('SKILL.md') ?? new Uint8Array());

/**
 * The agent folder the daemon reads pi's logins, models and mcp.json from: SEDGE_AGENT_DIR when it
 * moves them, else pi's own.
 */
export const piAgentDir = () =>
    process.env.SEDGE_AGENT_DIR ??
    process.env.SEDGE_CODING_AGENT_DIR ??
    process.env.PI_CODING_AGENT_DIR ??
    join(homedir(), '.pi', 'agent');

/** pi's skills folder, where sedge installs skills: in pi's agent folder, as pi finds it. */
export const skillsFolder = () =>
    join(
        process.env.SEDGE_CODING_AGENT_DIR ??
            process.env.PI_CODING_AGENT_DIR ??
            join(homedir(), '.pi', 'agent'),
        'skills',
    );
