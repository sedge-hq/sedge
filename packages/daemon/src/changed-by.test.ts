import { describe, expect, it } from 'vitest';
import { byText } from './apps';
import { changedBy } from './host';
import { workflowsUsing } from './workflows';

describe('changing an app that workflows use', () => {
    it('names them and what they filter on, so a renamed status gets fixed in them too', () => {
        const using = workflowsUsing(
            {
                workflows: {
                    investigate: {
                        nodes: {
                            start: { type: 'start', signal: 'app:board' },
                            entered: { type: 'filter', when: 'record.status = doing' },
                        },
                        edges: [{ from: 'start', to: 'entered' }],
                    },
                    intake: {
                        nodes: {
                            start: { type: 'start', signal: 'bugs' },
                            card: { type: 'app', app: 'board', action: 'add', record: '{}' },
                        },
                        edges: [{ from: 'start', to: 'card' }],
                    },
                    other: {
                        nodes: { start: { type: 'start', signal: 'app:notes' } },
                        edges: [],
                    },
                },
            },
            'board',
        );
        expect(using).toEqual([
            'investigate: starts from its changes; filters on `record.status = doing`',
            'intake: writes into it',
        ]);
    });
});

describe('who changed an app record', () => {
    it('is sedge and what woke it, or the workflow whose step it is, in its event text', () => {
        const telegram = changedBy({ thread: 'main', sources: ['telegram'], cwd: '/' });
        expect(telegram).toEqual({ kind: 'sedge', agent: 'main', from: ['telegram'] });
        expect(byText(telegram)).toBe(' (by sedge, from telegram)');

        const step = changedBy({
            thread: 'main#signal:workflow-dev-investigate#run:r1',
            sources: ['workflow:dev-investigate:triage'],
            cwd: '/',
        });
        expect(step).toEqual({ kind: 'workflow', workflow: 'dev-investigate' });
        expect(byText(step)).toBe(' (by the workflow dev-investigate)');

        const helper = changedBy({ thread: 'agent:ops', sources: ['timer'], cwd: '/' });
        expect(byText(helper)).toBe(' (by ops, from timer)');
        expect(byText({ kind: 'page' })).toBe('');
    });
});
