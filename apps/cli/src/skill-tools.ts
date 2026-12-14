import { confirmChange } from './chat-permissions';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { SkillInfo, SkillPreview } from '@sedge-hq/protocol';
import { Effect } from 'effect';
import { Type } from 'typebox';
import type { WithDaemon } from './connection-tools';

/**
 * Skills in the TUI: the agent's tools to list, find (on skills.sh), install, remove and update
 * them, and `/skills`. They go through the daemon (core's skills.ts does the work), which needs no
 * node, npm or git: a skill comes from GitHub as one archive. Installing shows each SKILL.md first.
 */

const text = (value: string) => ({
    content: [{ type: 'text' as const, text: value }],
    details: {},
});
const message = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);

const listed = (skills: ReadonlyArray<SkillInfo>) =>
    skills.length === 0
        ? 'No skills yet. find_skills searches skills.sh; install_skill adds one from GitHub.'
        : skills
              .map(
                  (s) =>
                      `- ${s.name}${s.source ? ` (from ${s.source})` : ' (yours)'}: ${s.description.split('\n')[0]}`,
              )
              .join('\n');

const previewText = (skills: ReadonlyArray<SkillPreview>) =>
    skills
        .map(
            (s) =>
                `${s.name}${s.installed ? ' (replaces the one installed)' : ''}: ${s.description}\nFiles: ${s.files.join(', ')}\n\n${s.text.slice(0, 3000)}${s.text.length > 3000 ? '\n…' : ''}`,
        )
        .join('\n\n────────\n\n');

export const registerSkillTools = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    pi.registerTool({
        name: 'skills',
        label: 'Skills',
        description:
            "The user's skills (in pi's skills folder, read by every chat and the daemon): each one's name, what it's for, and where it came from.",
        parameters: Type.Object({}),
        execute: async () => {
            const found = await withDaemon(({ client }) => client.Skills().pipe(Effect.result));
            return text(
                found._tag === 'Failure'
                    ? `Can't tell: ${message(found.failure)}`
                    : listed(found.success),
            );
        },
    });

    pi.registerTool({
        name: 'find_skills',
        label: 'Find skills',
        description:
            'Search skills.sh, the directory of agent skills, by words; each result has an id (owner/repo/skill) to install with install_skill, and how many people installed it.',
        parameters: Type.Object({ query: Type.String() }),
        execute: async (_id, params) => {
            const found = await withDaemon(({ client }) =>
                client.SearchSkills({ query: params.query }).pipe(Effect.result),
            );
            if (found._tag === 'Failure') return text(`Can't search: ${message(found.failure)}`);
            if (found.success.length === 0)
                return text(`Nothing on skills.sh for "${params.query}".`);
            return text(
                found.success
                    .slice(0, 20)
                    .map((s) => `- ${s.id}: ${s.name} (${s.installs} installs)`)
                    .join('\n'),
            );
        },
    });

    pi.registerTool({
        name: 'install_skill',
        label: 'Install skill',
        description:
            "Install skills from GitHub: `source` is owner/repo (all its skills), owner/repo/skill (one, as skills.sh's ids are) or a GitHub URL; `skills` picks some of a repository's.",
        parameters: Type.Object({
            source: Type.String(),
            skills: Type.Optional(Type.Array(Type.String())),
        }),
        execute: async (_id, params, _signal, onUpdate, ctx) => {
            onUpdate?.(text(`Fetching ${params.source}…`));
            const preview = await withDaemon(({ client }) =>
                client.PreviewSkills({ source: params.source }).pipe(Effect.result),
            );
            if (preview._tag === 'Failure')
                return text(`Can't install: ${message(preview.failure)}`);
            const chosen = params.skills?.length
                ? preview.success.filter((s) => params.skills!.includes(s.name))
                : preview.success;
            if (chosen.length === 0) return text(`${params.source} has no skills to install.`);
            const ok = await confirmChange(
                pi,
                ctx,
                `Install ${chosen.length === 1 ? `the skill "${chosen[0]!.name}"` : `${chosen.length} skills`} from ${params.source}?`,
                `Skills are instructions the agent follows when a task calls for them; their files can include scripts it may run.\n\n${previewText(chosen)}`,
            );
            if (!ok) return text('The user declined.');
            const installed = await withDaemon(({ client }) =>
                client
                    .InstallSkills({ source: params.source, skills: chosen.map((s) => s.name) })
                    .pipe(Effect.result),
            );
            return text(
                installed._tag === 'Failure'
                    ? `Not installed: ${message(installed.failure)}`
                    : `Installed ${installed.success.join(', ')}. New chats and the daemon's next runs have them.`,
            );
        },
    });

    pi.registerTool({
        name: 'remove_skill',
        label: 'Remove skill',
        description: "Remove one of the user's skills.",
        parameters: Type.Object({ name: Type.String() }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const ok = await confirmChange(
                pi,
                ctx,
                `Remove the skill "${params.name}"?`,
                'Its folder is deleted.',
            );
            if (!ok) return text('The user declined.');
            const removed = await withDaemon(({ client }) =>
                client.RemoveSkill({ name: params.name }).pipe(Effect.result),
            );
            return text(
                removed._tag === 'Failure'
                    ? `Not removed: ${message(removed.failure)}`
                    : `Removed ${params.name}.`,
            );
        },
    });

    pi.registerTool({
        name: 'update_skills',
        label: 'Update skills',
        description:
            'Install skills again from where they came from when they changed there: all of them, or the one named.',
        parameters: Type.Object({ name: Type.Optional(Type.String()) }),
        execute: async (_id, params) => {
            const updated = await withDaemon(({ client }) =>
                client.UpdateSkills({ name: params.name }).pipe(Effect.result),
            );
            if (updated._tag === 'Failure') return text(`Not updated: ${message(updated.failure)}`);
            return text(
                updated.success.length
                    ? `Updated ${updated.success.join(', ')}.`
                    : 'Everything is up to date.',
            );
        },
    });

    pi.registerCommand('skills', {
        description: 'Your skills, and where each came from: /skills',
        handler: async (_args, ctx) => {
            const found = await withDaemon(({ client }) => client.Skills().pipe(Effect.result));
            ctx.ui.notify(
                found._tag === 'Failure' ? message(found.failure) : listed(found.success),
                found._tag === 'Failure' ? 'error' : 'info',
            );
        },
    });
};
