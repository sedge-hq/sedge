import { cleanup, computed, effect, signal } from 'nsh';
import {
    linkGuide,
    setupEvidence,
    type SetupGuide,
} from '../../../packages/core/src/extension-brief';
import type { ExtensionPlan } from '../../../packages/protocol/src/extension-guide';
import { front } from './sessions';
import { daemon } from './store';

/** Only offer the active chat model. If it changes after a click,
 * the user gets another choice before anything is sent. */
export const guideModel = () => {
    const chat = front();
    const id = chat.model();
    if (!id.includes('/') || id.endsWith('/unknown') || chat.state() !== 'ready') return;
    return { id, label: chat.modelName() + ' · ' + id.slice(0, id.indexOf('/')) };
};
export const guideDisclosure = () => {
    const model = guideModel();
    if (!model) return 'No model needed. See what the extension adds and how to get started.';
    const billing = model.id.startsWith('sedge-local/')
        ? 'Runs on this computer.'
        : 'Provider charges may apply.';
    return (
        'Guided setup shares package notes and available actions with ' +
        model.label +
        '. ' +
        billing
    );
};

type Result = {
    key: string;
    chat: ReturnType<typeof front>;
    model: string;
    guide: SetupGuide | null;
};
const recent = new WeakMap<ReturnType<typeof front>, Result>();

export function guidance(
    input: () => Parameters<typeof setupEvidence>[0],
    ready: () => boolean,
    requested?: string,
) {
    const evidence = computed(() => setupEvidence(input()));
    const key = computed(() => JSON.stringify(evidence().brief));
    const status = signal<Result | null>(recent.get(front()) ?? null);
    const working = signal(false);
    const paused = signal(!requested);
    const model = () => guideModel()?.id;
    const result = computed(() => {
        const r = status();
        return r && r.chat === front() && r.model === model() && r.key === key() ? r : null;
    });
    const plan = () => (paused() ? null : result()?.guide);
    let token = 0;
    let active: string | undefined;
    let owner = front();
    let wanted = requested;
    let disposed = false;
    const stop = () => {
        token++;
        wanted = undefined;
        if (active !== undefined) daemon.interrupt(active);
        active = undefined;
        working.set(false);
    };
    const generate = async () => {
        const id = model();
        if (!id || working() || !ready() || disposed) return;
        paused.set(false);
        if (result()?.guide) return;
        owner = front();
        const ticket = ++token;
        const snapshot = evidence();
        const label = key();
        working.set(true);
        const answer = await daemon
            .call<ExtensionPlan | null>(
                'PlanExtensionSetup',
                { ...snapshot.brief, model: id },
                (request) => {
                    active = request;
                },
            )
            .catch(() => null);
        if (ticket !== token || disposed) return;
        active = undefined;
        working.set(false);
        if (owner !== front() || model() !== id || label !== key()) return;
        const data = { chat: owner, key: label, model: id, guide: linkGuide(snapshot, answer) };
        if (data.guide) recent.set(owner, data);
        status.set(data);
    };
    effect(() => {
        if (owner !== front()) {
            stop();
            owner = front();
            paused.set(true);
            status.set(recent.get(owner) ?? null);
        }
        if (wanted && ready()) {
            const expected = wanted;
            wanted = undefined;
            if (model() === expected && evidence().brief.facts.length) void generate();
        }
    });
    cleanup(() => {
        disposed = true;
        stop();
    });
    return {
        result,
        working,
        plan,
        generate,
        canGenerate: () => !!model() && ready() && !!evidence().brief.facts.length,
        useLocal: () => {
            stop();
            paused.set(true);
        },
    };
}
