import type { Item } from './pi';
import { activityLabel } from './chat-activity';

export const sendMode = (selected: 'steer' | 'queue' = 'steer', alternate = false) =>
    (selected === 'steer') !== alternate ? 'steer' : 'followUp';

export type Stage =
    | { kind: 'preparing'; tool?: string }
    | { kind: 'retry'; attempt: number; total: number }
    | { kind: 'compact' }
    | { kind: 'thinking' }
    | { kind: 'writing' };

function preparing(name?: string) {
    switch (name) {
        case 'save_app':
            return 'Building the app';
        case 'save_dashboard':
            return 'Building the dashboard';
        case 'save_workflow':
            return 'Building the workflow';
        case 'write':
        case 'edit':
            return 'Preparing changes';
        case 'bash':
            return 'Preparing a command';
        default:
            return 'Preparing the next step';
    }
}

/** Only describe activity that the current run reported. A turn can carry on long
 * after some text appeared, including while the model is generating a tool call. */
export function turnStatus(items: readonly Item[], stage?: Stage) {
    let running: Extract<Item, { kind: 'tool' }> | undefined;
    for (let index = items.length - 1; index >= 0; index--) {
        const item = items[index]!;
        if (item.kind === 'user' && !item.midTurn) break;
        if (item.kind === 'dialog' && item.answered === undefined)
            return { label: 'Waiting for your answer', question: item.id };
        if (item.kind === 'tool' && item.state === 'running') {
            if (item.input?.asking) return { label: 'Waiting for your input', question: item.id };
            running ??= item;
        }
    }
    if (stage?.kind === 'retry') return { label: `Retrying · ${stage.attempt} of ${stage.total}` };
    if (stage?.kind === 'compact') return { label: 'Summarizing the conversation' };
    if (running) return { label: activityLabel([running]) };
    if (stage?.kind === 'preparing') return { label: preparing(stage.tool) };
    if (stage?.kind === 'thinking') return { label: 'Thinking' };
    if (stage?.kind === 'writing') return { label: 'Writing a reply' };
    const last = items.at(-1);
    if (last?.kind === 'assistant' && !last.done) {
        if (last.text) return { label: 'Writing a reply' };
        if (last.thinking) return { label: 'Thinking' };
    }
    return { label: 'Working' };
}

export function elapsed(start: number, now: number) {
    const seconds = Math.max(0, Math.floor((now - start) / 1000));
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
