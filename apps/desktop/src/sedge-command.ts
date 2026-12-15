// `/sedge` in the app's chat, as the TUI's (apps/cli/src/extension.ts) does it, with the app's
// pages instead of the terminal dashboard: a tab opens Activity on it (or an agent's page, or
// Memory); status, run, tell, approve, deny and stop call the daemon and say so in the chat; help
// and an unknown word show the commands (packages/core sedge-help.ts, shared with the TUI).
import { starterChoices } from '../../../packages/core/src/starters';
import { onboardingOpen, onboardingStep } from './onboarding';
import { chooseOption } from './modelpicker';
import { pickAgent } from './agent-picker';
import { startChat } from './screens/chat';
import { front } from './sessions';
import { SEDGE_TABS } from '../../../packages/core/src/sedge-help';
import { tabPage } from './sedge-pages';
import { daemonWords, stopNow } from './lifecycle';
import { activityTab } from './screens/activity';
import { openAgent } from './screens/agent';
import { screen } from './shell';
import { daemon } from './store';

const errorText = (e: unknown) =>
    (/"message":"((?:[^"\\]|\\.)*)"/.exec(String(e))?.[1] ?? String(e)).replace(/^Error: /, '');

export async function sedgeCommand(args: string) {
    const pi = front();
    const [sub = '', ...rest] = args.trim().split(/\s+/).filter(Boolean);
    if (sub === '' || (SEDGE_TABS as ReadonlyArray<string>).includes(sub)) {
        const page = tabPage(sub, rest[0]);
        if (page.agent) openAgent(page.agent);
        else {
            if (page.tab) activityTab.set(page.tab as never);
            screen.set(page.screen as never);
        }
        return;
    }
    if (sub === 'setup') {
        onboardingStep.set(0);
        onboardingOpen.set(true);
        return;
    }
    if (sub === 'starters') {
        const options = starterChoices();
        return chooseOption(
            'Pick an idea to edit before sending',
            options.map((s, i) => ({
                label: `${s.kind} · ${s.title}`,
                value: String(i),
                detail: s.detail,
            })),
            null,
            (id) => {
                const s = options[Number(id)];
                if (s) startChat(s.prompt);
            },
        );
    }
    if (sub === 'tell' && !rest.length) return pickAgent();
    if (sub === 'status') {
        const w = daemonWords();
        return pi.note(`sedge: ${w.title}. ${w.detail}`);
    }
    // `bg` is the old name of `run`.
    if (sub === 'run' || sub === 'bg' || sub === 'tell') {
        const agent = sub === 'tell' ? rest.shift() : undefined;
        const task = rest.join(' ');
        if (!task || (sub === 'tell' && !agent))
            return pi.note(
                sub === 'tell' ? 'Usage: /sedge tell <agent> <task>' : 'Usage: /sedge run <task>',
            );
        // Fire and forget, as the TUI: the daemon owns the run, and you hear when it's done.
        let id: string | null = null;
        void daemon
            .stream(
                'Prompt',
                { text: task, cwd: pi.cwd, ...(agent ? { agent } : {}) },
                () => id && daemon.interrupt(id),
                (started) => (id = started),
            )
            .catch((e) => pi.note(`Couldn't hand it over: ${errorText(e)}`));
        return pi.note(
            agent ? `Handed to ${agent}.` : 'Handed to sedge; you’re told when it’s done.',
        );
    }
    if (sub === 'approve' || sub === 'deny') {
        const id = rest[0]?.replace(/^#/, '');
        if (!id) return pi.note(`Usage: /sedge ${sub} <id>`);
        try {
            await daemon.call('Decide', { id, approve: sub === 'approve' });
        } catch (e) {
            return pi.note(errorText(e));
        }
        return pi.note(
            sub === 'approve'
                ? `Approved #${id}: the agent makes that call now.`
                : `Denied #${id}: the agent finds another way.`,
        );
    }
    if (sub === 'stop') {
        await stopNow();
        return pi.note('sedge stops once its current task finishes.');
    }
    if (sub === 'help') return pi.help();
    pi.help(`There's no /sedge command or tab called "${sub}".`);
}
