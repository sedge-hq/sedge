import {
    installedSkills,
    installSkill,
    parseSkillSource,
    previewSkills,
    removeSkill,
    searchSkills,
    skillHash,
    skillsFolder,
    skillText,
    type FoundSkill,
    type SkillSource,
} from '@sedge-hq/core';

/**
 * Skills for the daemon's RPCs and its agent's setup tools (core's skills.ts does the work): what's
 * installed in pi's skills folder, skills.sh's search, a source's skills before they're installed,
 * installing, removing and updating. Every run reads the folder afresh, so a new skill is there at
 * the next one, in the TUI and the app's chats as well.
 */

const sourceOf = (text: string): SkillSource => {
    const source = parseSkillSource(text);
    if (!source)
        throw new Error(
            `"${text}" isn't a skill source: give owner/repo, owner/repo/skill (as skills.sh shows it) or a GitHub URL.`,
        );
    return source;
};

export const listSkills = async () =>
    (await installedSkills(skillsFolder())).map((s) => ({
        name: s.name,
        description: s.description,
        ...(s.note ? { source: s.note.source, installedAt: s.note.installedAt } : {}),
    }));

export const findSkills = (query: string) => searchSkills(query);

const previewed = (skills: ReadonlyArray<FoundSkill>, installed: ReadonlySet<string>) =>
    skills.map((s) => ({
        name: s.name,
        description: s.description,
        folder: s.folder,
        files: [...s.files.keys()].sort(),
        text: skillText(s),
        installed: installed.has(s.name),
    }));

export const previewSource = async (source: string) => {
    const skills = await previewSkills(sourceOf(source));
    const installed = new Set((await installedSkills(skillsFolder())).map((s) => s.name));
    return previewed(skills, installed);
};

/** Installs a source's skills, or the ones named; the names installed. */
export const installFrom = async (source: string, names?: ReadonlyArray<string>) => {
    const parsed = sourceOf(source);
    const found = await previewSkills(parsed);
    const chosen = names?.length ? found.filter((s) => names.includes(s.name)) : found;
    if (chosen.length === 0) throw new Error(`None of ${names?.join(', ')} is in ${source}.`);
    for (const skill of chosen) await installSkill(skillsFolder(), skill, parsed);
    return chosen.map((s) => s.name);
};

export const removeInstalled = async (name: string) => {
    if (!(await removeSkill(skillsFolder(), name)))
        throw new Error(`There's no skill called ${name}.`);
};

/** Installs skills again from their sources when what's there now differs; the names updated. */
export const updateInstalled = async (name?: string) => {
    const updated: Array<string> = [];
    for (const skill of await installedSkills(skillsFolder())) {
        if (name && skill.name !== name) continue;
        if (!skill.note) continue;
        const source = parseSkillSource(skill.note.source);
        if (!source) continue;
        const [latest] = await previewSkills({ ...source, skill: skill.name });
        if (!latest || skillHash(latest.files) === skill.note.hash) continue;
        await installSkill(skillsFolder(), latest, source);
        updated.push(skill.name);
    }
    if (
        name &&
        updated.length === 0 &&
        !(await installedSkills(skillsFolder())).some((s) => s.name === name)
    )
        throw new Error(`There's no skill called ${name}.`);
    return updated;
};

/** A source's skills as text, for an approval: what each is for and what it tells the agent. */
export const describePreview = (skills: Awaited<ReturnType<typeof previewSource>>) =>
    skills
        .map(
            (s) =>
                `${s.name}${s.installed ? ' (replaces the one installed)' : ''}: ${s.description}\nFiles: ${s.files.join(', ')}\n--- SKILL.md ---\n${s.text.slice(0, 4000)}${s.text.length > 4000 ? '\n…' : ''}`,
        )
        .join('\n\n');
