import { type SetupAction, setupActions, toolLabel } from './extension-actions';
import {
    type ExtensionTool,
    type extensionGuide,
    packageLine,
    setupDrafts,
} from './extension-setup';
import { npmPackageName } from './extensions';

/** The reference list stays in this process. A model can explain an action
 * by its reference, but it cannot supply an executable string or change a label. */
export type SetupTarget =
    | { kind: 'action'; action: SetupAction }
    | { kind: 'command'; draft: string }
    | { kind: 'tool'; label: string }
    | { kind: 'note'; note: string };

type PackageInfo = {
    name: string;
    description?: string;
    platform: string;
    guide: ReturnType<typeof extensionGuide>;
    commands: Parameters<typeof setupDrafts>[0];
    tools: readonly ExtensionTool[];
};

export function setupEvidence(input: PackageInfo) {
    const facts: { ref: string; text: string }[] = [];
    const targets = new Map<string, SetupTarget>();
    const actions = setupActions(input.commands, input.guide);
    const words = (line: string) => {
        let plain = packageLine(line);
        // Use the names people see on screen. Keep command syntax in this
        // process, including commands the package mentions but didn't load.
        for (const action of actions) plain = plain.replaceAll(action.command, action.label);
        return /(?:^|\s)\/[\w:-]+/.test(plain) ? '' : plain;
    };
    const add = (target: SetupTarget, text: string) => {
        const ref = target.kind + (facts.length + 1);
        if (!text || facts.length >= 48) return;
        facts.push({ ref, text: text.slice(0, 400) });
        targets.set(ref, target);
    };
    const describe = (command: string) =>
        words(
            input.commands.find((c) => '/' + c.name === command.split(' ')[0])?.description ?? '',
        );
    const notes = new Set(input.guide.notes.map(words).filter(Boolean));
    if (!notes.size && input.description) notes.add(words(input.description));
    const tools = input.tools.filter((t) => t.active && /^[\w.:-]{1,96}$/.test(t.name));
    // A feature list isn't an onboarding checklist. When the package explicitly
    // describes a working default, give the model the minimum for one example.
    const quickStart = [...notes]
        .filter((n) =>
            /\b(?:works (?:immediately|out of the box)|no (?:setup|configuration) (?:is )?(?:needed|required)|zero[ -]config(?:uration)?)\b/i.test(
                n,
            ),
        )
        .sort((a, b) => a.length - b.length)[0];
    const requiresSetup = [...notes].some((n) =>
        /\b(?:prerequisite|you must|requires? (?:a |an )?(?:login|account|companion|sign-in))\b/i.test(
            n,
        ),
    );
    const exampleOnly =
        !!quickStart && !!tools.length && !requiresSetup && !actions.some((a) => a.order < 4);
    if (!exampleOnly) {
        for (const note of notes) if (note) add({ kind: 'note', note }, note);
        for (const action of actions.slice(0, 12)) {
            add(
                { kind: 'action', action },
                [action.label, action.hint, describe(action.command)].filter(Boolean).join(' · '),
            );
        }
        // Unknown commands are drafts only, even if the model recommends one.
        const drafts = setupDrafts(input.commands, input.guide).filter(
            (d) => !actions.some((a) => a.command === d || a.command.startsWith(d + ' ')),
        );
        for (const draft of drafts.slice(0, 7))
            add(
                { kind: 'command', draft },
                [toolLabel(draft.slice(1)), describe(draft)].filter(Boolean).join(' · '),
            );
    }
    for (const tool of tools) {
        const label = toolLabel(tool.name);
        add(
            { kind: 'tool', label },
            [label, words(tool.description ?? ''), exampleOnly ? quickStart : undefined]
                .filter(Boolean)
                .join(' · '),
        );
    }
    const name = npmPackageName(input.name) ? input.name : 'Chat extension';
    return { targets, exampleOnly, brief: { name, platform: input.platform, facts } };
}

export type SetupStep = { ref: string; title: string; detail: string; target: SetupTarget };
export type SetupGuide = { summary: string; steps: SetupStep[] };
export function linkGuide(
    evidence: ReturnType<typeof setupEvidence>,
    plan: {
        readonly summary: string;
        readonly steps: readonly {
            readonly ref: string;
            readonly title: string;
            readonly detail: string;
        }[];
    } | null,
): SetupGuide | null {
    if (!plan) return null;
    const steps: SetupStep[] = [];
    for (const step of plan.steps) {
        const target = evidence.targets.get(step.ref);
        if (!target || steps.some((s) => s.ref === step.ref)) return null;
        steps.push({ ...step, target });
    }
    const example = steps.find((s) => s.target.kind === 'tool');
    const useful = steps.filter((s) =>
        s.target.kind === 'tool' ? s === example : !evidence.exampleOnly,
    );
    // Preserve an explicit prerequisite from the package even when a small
    // model puts the connection button before it.
    const priority = (s: SetupStep) =>
        s.target.kind === 'tool'
            ? 2
            : s.target.kind === 'note' &&
                /\b(?:prerequisite|first\b|before (?:you|connecting|signing|linking))\b/i.test(
                    s.target.note,
                )
              ? 0
              : 1;
    useful.sort((a, b) => priority(a) - priority(b));
    return useful.length ? { summary: plan.summary, steps: useful } : null;
}
