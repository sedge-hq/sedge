import { chooseOption } from './modelpicker';
import { agentThread, screen, talkTo } from './shell';
import { agents, type AgentInfo } from './store';

export const agentName = (a: AgentInfo) => (a.name === 'main' ? 'sedge' : a.name);
export const agentPurpose = (a: AgentInfo) =>
    a.purpose ||
    (a.name === 'main'
        ? 'Your ongoing conversation for tasks, reminders and updates.'
        : 'Open this agent’s conversation.');

/** Chats have their own model and folder. Selecting an agent visits its ongoing thread. */
export function pickAgent(thread?: string) {
    const all = agents();
    chooseOption(
        'Open a conversation',
        [
            ...all.map((a) => ({
                value: agentThread(a.name),
                label: [
                    a.icon,
                    agentName(a),
                    a.running ? '· Working' : a.pending ? '· ' + a.pending + ' queued' : '',
                ]
                    .filter(Boolean)
                    .join(' '),
                detail: agentPurpose(a),
            })),
            {
                label: 'Manage agents',
                value: 'manage',
                detail: 'Create an agent or change its model, instructions and permissions.',
            },
        ],
        thread ?? null,
        (value) => {
            const a = all.find((a) => agentThread(a.name) === value);
            if (a) talkTo(a.name);
            else screen.set('agents');
        },
    );
}
