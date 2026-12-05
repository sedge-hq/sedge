import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    fetchRepository,
    findSkills,
    frontmatter,
    installedSkills,
    installSkill,
    parseSkillSource,
    previewSkills,
    removeSkill,
    searchSkills,
    skillHash,
    untar,
} from './skills';

const enc = (s: string) => new TextEncoder().encode(s);
const files = (entries: Record<string, string>) =>
    new Map(Object.entries(entries).map(([p, t]) => [p, enc(t)]));
const md = (name: string, description = `What ${name} does`) =>
    `---\nname: ${name}\ndescription: ${description}\n---\n\nDo ${name} things.\n`;

/** A repository as GitHub's archive has it: a .tar.gz with a top folder. */
const archive = async (entries: Record<string, string>) => {
    const dir = await mkdtemp(join(tmpdir(), 'sedge-skills-'));
    const top = join(dir, 'repo-abc123');
    for (const [path, text] of Object.entries(entries)) {
        await mkdir(dirname(join(top, path)), { recursive: true });
        await writeFile(join(top, path), text);
    }
    // Relative paths from the folder itself: Git for Windows' tar reads `C:\…` as a remote host.
    const proc = Bun.spawn(['tar', 'czf', 'repo.tar.gz', 'repo-abc123'], { cwd: dir });
    if ((await proc.exited) !== 0) throw new Error('tar could not make the archive');
    return new Uint8Array(await readFile(join(dir, 'repo.tar.gz')));
};

describe('skill sources', () => {
    it('reads what people paste: owner/repo, a skill of it, a version, a GitHub URL', () => {
        expect(parseSkillSource('anthropics/skills')).toEqual({
            owner: 'anthropics',
            repo: 'skills',
        });
        expect(parseSkillSource('anthropics/skills/pdf')).toEqual({
            owner: 'anthropics',
            repo: 'skills',
            skill: 'pdf',
        });
        expect(parseSkillSource('npx skills add vercel-labs/agent-skills@v1.2.0')).toEqual({
            owner: 'vercel-labs',
            repo: 'agent-skills',
            ref: 'v1.2.0',
        });
        expect(parseSkillSource('vercel-labs/agent-skills@react-best-practices')).toMatchObject({
            skill: 'react-best-practices',
        });
        expect(
            parseSkillSource('https://github.com/anthropics/skills/tree/main/skills/pdf'),
        ).toEqual({ owner: 'anthropics', repo: 'skills', ref: 'main', path: 'skills/pdf' });
        expect(parseSkillSource('just some words')).toBeUndefined();
    });

    it('reads frontmatter, folded descriptions and internal skills', () => {
        expect(frontmatter(md('pdf'))).toEqual({
            name: 'pdf',
            description: 'What pdf does',
            internal: false,
        });
        expect(
            frontmatter(
                '---\nname: "x"\ndescription: >\n  Two lines\n  of it.\nmetadata:\n  internal: true\n---\n',
            ),
        ).toEqual({ name: 'x', description: 'Two lines of it.', internal: true });
        expect(
            frontmatter('---\nname: q\ndescription: "Say \\"hi\\" back"\n---\n').description,
        ).toBe('Say "hi" back');
        expect(frontmatter("---\nname: q\ndescription: 'It''s fine'\n---\n").description).toBe(
            "It's fine",
        );
    });
});

describe('finding skills in a repository', () => {
    it('looks in skills/ (two levels deep too) before anywhere else, as skills.sh does', () => {
        const found = findSkills(
            files({
                'README.md': '# repo',
                'skills/pdf/SKILL.md': md('pdf'),
                'skills/pdf/scripts/fill.py': 'print(1)',
                'skills/docs/word/SKILL.md': md('word'),
                'examples/demo/SKILL.md': md('demo'),
            }),
        );
        expect(found.map((s) => s.name)).toEqual(['word', 'pdf']);
        expect([...found.find((s) => s.name === 'pdf')!.files.keys()].sort()).toEqual([
            'SKILL.md',
            'scripts/fill.py',
        ]);
    });

    it('takes a root SKILL.md as the one skill, and searches everywhere when no folder has one', () => {
        expect(
            findSkills(files({ 'SKILL.md': md('solo'), 'x.txt': 'x' })).map((s) => s.name),
        ).toEqual(['solo']);
        expect(
            findSkills(files({ 'tools/deep/a/b/SKILL.md': md('deep') })).map((s) => s.name),
        ).toEqual(['deep']);
    });

    it('hashes a skill as skills.sh does, so the two agree', () => {
        // skills.sh's published test vectors.
        expect(skillHash(new Map())).toBe(
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        );
        expect(skillHash(files({ 'SKILL.md': '# hi\n' }))).toBe(
            '93c36952d8843b33e68ae970ebabcc03e1687c9bb0dd1ecaf357060318952f55',
        );
        // Windows line ends and metadata.json don't change it.
        expect(skillHash(files({ 'SKILL.md': '# hi\r\n', 'metadata.json': '{}' }))).toBe(
            '93c36952d8843b33e68ae970ebabcc03e1687c9bb0dd1ecaf357060318952f55',
        );
    });
});

describe('installing skills without node or git', () => {
    it("unpacks GitHub's archive of a repository and installs the skill asked for", async () => {
        const gz = await archive({
            'skills/pdf/SKILL.md': md('pdf'),
            'skills/pdf/forms.md': 'How to fill forms.',
            'skills/xlsx/SKILL.md': md('xlsx'),
            'node_modules/junk/SKILL.md': md('junk'),
        });
        expect([...untar(gz).keys()].sort()).toEqual([
            'skills/pdf/SKILL.md',
            'skills/pdf/forms.md',
            'skills/xlsx/SKILL.md',
        ]);
        const asked: Array<string> = [];
        const fetcher = (async (url: string) => {
            asked.push(url);
            return new Response(gz);
        }) as unknown as typeof fetch;
        const source = parseSkillSource('acme/skills/pdf')!;
        const [pdf] = await previewSkills(source, fetcher);
        expect(asked).toEqual(['https://codeload.github.com/acme/skills/tar.gz/HEAD']);
        expect(pdf!.name).toBe('pdf');

        const home = await mkdtemp(join(tmpdir(), 'sedge-skills-home-'));
        const dir = join(home, 'skills');
        const folder = await installSkill(dir, pdf!, source);
        expect(await readFile(join(folder, 'forms.md'), 'utf8')).toBe('How to fill forms.');
        const listed = await installedSkills(dir);
        expect(listed.map((s) => [s.name, s.description, s.note?.source])).toEqual([
            ['pdf', 'What pdf does', 'acme/skills/pdf'],
        ]);
        expect(listed[0]!.note!.hash).toBe(skillHash(pdf!.files));
        expect(await removeSkill(dir, 'pdf')).toBe(true);
        expect(await installedSkills(dir)).toEqual([]);
        expect(await removeSkill(dir, 'pdf')).toBe(false);
    });

    it('says which skills a repository has when the one asked for is not there', async () => {
        const gz = await archive({ 'skills/pdf/SKILL.md': md('pdf') });
        const fetcher = (async () => new Response(gz)) as unknown as typeof fetch;
        await expect(previewSkills(parseSkillSource('acme/skills/docx')!, fetcher)).rejects.toThrow(
            'acme/skills has no skill called docx (it has: pdf).',
        );
        const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
        await expect(fetchRepository(parseSkillSource('acme/nope')!, missing)).rejects.toThrow(
            "GitHub has no acme/nope (or it's private).",
        );
    });

    it('searches skills.sh by words, and skips one letter', async () => {
        const fetcher = (async (url: string) => {
            expect(url).toBe('https://skills.sh/api/search?q=pdf%20forms');
            return Response.json({
                skills: [
                    {
                        id: 'anthropics/skills/pdf',
                        source: 'anthropics/skills',
                        skillId: 'pdf',
                        name: 'pdf',
                        installs: 9,
                    },
                ],
            });
        }) as unknown as typeof fetch;
        expect(await searchSkills('pdf forms', fetcher)).toEqual([
            {
                id: 'anthropics/skills/pdf',
                source: 'anthropics/skills',
                skill: 'pdf',
                name: 'pdf',
                installs: 9,
            },
        ]);
        expect(await searchSkills('p', fetcher)).toEqual([]);
    });
});
