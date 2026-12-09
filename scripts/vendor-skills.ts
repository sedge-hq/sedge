/**
 * Copies the skills sedge ships from the exact versions it pins: ui-sdk's (with its web components'
 * docs, which the skill reads) and agent-browser's core skill. They go into `skills/` beside sedge's
 * own `sedge-apps`, each with a note on how it applies inside sedge. Run it after changing a pin
 * (and change the desktop app's ui-sdk and the bundled agent-browser with it):
 *
 *   bun scripts/vendor-skills.ts
 */
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_BROWSER_VERSION, SHADCN_VERSION, UI_SDK_VERSION } from '../packages/core/src/pins';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skills = join(root, 'skills');

/** A package's files from the npm registry, unpacked into a folder of its own. */
const unpack = async (name: string, version: string) => {
    const meta = (await (await fetch(`https://registry.npmjs.org/${name}/${version}`)).json()) as {
        dist: { tarball: string; integrity: string };
    };
    const bytes = new Uint8Array(await (await fetch(meta.dist.tarball)).arrayBuffer());
    const [algorithm, expected] = meta.dist.integrity.split('-') as [string, string];
    const actual = new Bun.CryptoHasher(algorithm as 'sha512').update(bytes).digest('base64');
    if (actual !== expected) throw new Error(`${name}@${version} doesn't match its checksum`);
    const dir = await mkdtemp(join(tmpdir(), 'sedge-vendor-'));
    await writeFile(join(dir, 'package.tgz'), bytes);
    const tar = Bun.spawnSync(['tar', 'xzf', 'package.tgz'], { cwd: dir });
    if (tar.exitCode !== 0) throw new Error(`couldn't unpack ${name}: ${tar.stderr.toString()}`);
    return join(dir, 'package');
};

/** A SKILL.md with a note put after its frontmatter. */
const withNote = (skill: string, note: string) => {
    const end = skill.indexOf('\n---', 3);
    return end < 0
        ? `${note}\n\n${skill}`
        : `${skill.slice(0, end + 4)}\n\n${note}\n${skill.slice(end + 4)}`;
};

const core = await unpack('@ui-sdk/core', UI_SDK_VERSION);
const web = await unpack('@ui-sdk/web', UI_SDK_VERSION);
const uiSdk = join(skills, 'ui-sdk');
await rm(uiSdk, { recursive: true, force: true });
await cp(join(core, 'skills/ui-sdk'), uiSdk, { recursive: true });
await cp(join(web, 'docs'), join(uiSdk, 'docs'), { recursive: true });
await cp(join(core, 'LICENSE'), join(uiSdk, 'LICENSE'));
await writeFile(
    join(uiSdk, 'SKILL.md'),
    withNote(
        await readFile(join(uiSdk, 'SKILL.md'), 'utf8'),
        `> **In sedge** (ui-sdk ${UI_SDK_VERSION}): you build web components pages for sedge's apps, and the sedge-apps skill says how. Nothing is installed: the page already has every ui-sdk element and \`window.ui\`. The web components docs are in \`docs/\` next to this file: read \`docs/llms.txt\` first, where this skill says \`node_modules/@ui-sdk/web/docs/\`. There is no typecheck or test step for a page; check it as sedge-apps says.`,
    ),
);

const browser = await unpack('agent-browser', AGENT_BROWSER_VERSION);
const agentBrowser = join(skills, 'agent-browser');
await rm(agentBrowser, { recursive: true, force: true });
await cp(join(browser, 'skill-data/core'), agentBrowser, { recursive: true });
await cp(join(browser, 'LICENSE'), join(agentBrowser, 'LICENSE'));
await writeFile(
    join(agentBrowser, 'SKILL.md'),
    withNote(
        // Its name is `core` in agent-browser; beside other skills it's agent-browser.
        (await readFile(join(agentBrowser, 'SKILL.md'), 'utf8')).replace(
            /^name: core$/m,
            'name: agent-browser',
        ),
        `> **In sedge** (agent-browser ${AGENT_BROWSER_VERSION}): drive the browser with the \`browser\` tool, which runs one agent-browser command (\`args\`, without \`agent-browser\` in front) in sedge's own session; the user watches it in the desktop app's Browser pane and can take over there. Don't run \`agent-browser install\` or set up sessions yourself: sedge does. Shell examples below translate to one \`browser\` call per command.`,
    ),
);

// shadcn's skill lives in its repository, not its package: the files of the release sedge pins.
const SHADCN_FILES = [
    'SKILL.md',
    'customization.md',
    'rules/base-vs-radix.md',
    'rules/chat.md',
    'rules/composition.md',
    'rules/forms.md',
    'rules/icons.md',
    'rules/styling.md',
    'rules/ui-sdk.md',
];
const shadcnRaw = (path: string) =>
    `https://raw.githubusercontent.com/shadcn-ui/ui/${encodeURIComponent(`shadcn@${SHADCN_VERSION}`)}/${path}`;
const shadcn = join(skills, 'shadcn');
await rm(shadcn, { recursive: true, force: true });
for (const file of SHADCN_FILES) {
    const response = await fetch(shadcnRaw(`skills/shadcn/${file}`));
    if (!response.ok) throw new Error(`shadcn's skill: ${file} (${response.status})`);
    await mkdir(dirname(join(shadcn, file)), { recursive: true });
    await writeFile(join(shadcn, file), await response.text());
}
await writeFile(join(shadcn, 'LICENSE'), await (await fetch(shadcnRaw('LICENSE.md'))).text());
// The project it would ask the CLI about is sedge's app SDK: said here, so nothing runs.
const sdkDir = join(root, 'app-sdk');
const components = (
    await Array.fromAsync(new Bun.Glob('*.tsx').scan(join(sdkDir, 'src/components/ui')))
)
    .map((f) => f.replace(/\.tsx$/, ''))
    .sort();
const info = {
    base: 'ui-sdk',
    style: JSON.parse(await readFile(join(sdkDir, 'components.json'), 'utf8')).style,
    framework: 'React 19, bundled by sedge (no Vite, no Next.js)',
    tailwind: "v4, CSS variables (sedge's light and dark)",
    iconLibrary: 'lucide-react',
    aliases: {
        ui: '@/components/ui',
        utils: '@/lib/utils',
        hooks: '@/hooks',
        sedge: '@/components/sedge',
        app: '@app',
    },
    installed: components,
};
const shadcnSkill = (await readFile(join(shadcn, 'SKILL.md'), 'utf8')).replace(
    /```json\n!`npx shadcn@latest info --json`\n```/,
    `\`\`\`json\n${JSON.stringify(info, null, 2)}\n\`\`\``,
);
await writeFile(
    join(shadcn, 'SKILL.md'),
    withNote(
        shadcnSkill.replace(/^allowed-tools:.*\n/m, ''),
        `> **In sedge** (shadcn ${SHADCN_VERSION}, base \`ui-sdk\`): you write sedge's apps, and the sedge-apps skill says how. Every component below is installed already, from \`@/components/ui/<name>\`; there is no shadcn CLI, npm or shell step: don't run \`shadcn\`, \`npx\` or \`bunx\`, and don't add packages. The project's context is the JSON below, written for you. Where this skill links to cli.md, mcp.md or registry.md, skip it. Follow its rules (and rules/ui-sdk.md for the base) for everything you write.`,
    ),
);

await mkdir(skills, { recursive: true });
console.log(`skills/ui-sdk from @ui-sdk/core and @ui-sdk/web ${UI_SDK_VERSION}`);
console.log(`skills/shadcn from shadcn-ui/ui at shadcn@${SHADCN_VERSION}`);
console.log(`skills/agent-browser from agent-browser ${AGENT_BROWSER_VERSION}`);
