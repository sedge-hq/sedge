import { packageLine, setupDrafts, type extensionGuide } from './extension-setup';

/** Translate common extension entry points into tasks. Unrecognized commands
 * stay under "Commands" and can only populate the editor, never run here. */
export type SetupAction = {
    label: string;
    command: string;
    hint: string;
    order: number;
};
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const known: Record<string, { label: string; hint: string; order: number }> = {
    onboard: { label: 'Get started', hint: 'Follow the extension’s setup steps.', order: 1 },
    setup: { label: 'Set up', hint: 'Open the extension’s setup assistant.', order: 1 },
    init: { label: 'Get started', hint: 'Initialize the extension in this chat.', order: 1 },
    connect: { label: 'Connect', hint: 'Open the connection steps.', order: 1 },
    login: { label: 'Sign in', hint: 'Sign in with the service you want to use.', order: 2 },
    signin: { label: 'Sign in', hint: 'Sign in with the service you want to use.', order: 2 },
    auth: { label: 'Sign in', hint: 'Review the extension’s sign-in instructions.', order: 2 },
    authorize: {
        label: 'Authorize',
        hint: 'Grant this extension access. Only continue if you trust it.',
        order: 2,
    },
    configure: {
        label: 'Choose settings',
        hint: 'Set your preferences for the extension.',
        order: 3,
    },
    config: { label: 'Choose settings', hint: 'Set your preferences for the extension.', order: 3 },
    status: { label: 'Check status', hint: 'See the status reported by this extension.', order: 4 },
    check: { label: 'Check setup', hint: 'Ask the extension to check its setup.', order: 4 },
    doctor: { label: 'Check connection', hint: 'Run the extension’s connection checks.', order: 4 },
    help: {
        label: 'Show help',
        hint: 'Read the instructions provided by this extension.',
        order: 5,
    },
};

export function setupActions(
    commands: Parameters<typeof setupDrafts>[0],
    guide: ReturnType<typeof extensionGuide>,
): SetupAction[] {
    const steps = setupDrafts(commands, guide)
        .flatMap((command) => {
            const [root, argument] = command.slice(1).split(' ');
            const action = (argument ?? root!.split(/[-_:]/).at(-1)!).toLowerCase();
            if (!Object.hasOwn(known, action)) return [];
            const item = { ...known[action]!, command };
            // Use the package's own explanation when the command description
            // gives an unambiguous one-line task, preserving the trust reminder.
            const doc = commands.find((c) => c.name === root)?.description ?? '';
            const line = doc
                .split(/\r?\n/)
                .map((s) => s.trim())
                .find((s) => s.startsWith(command + ' '));
            const note = line
                ?.slice(command.length)
                .match(/^\s*(?:\[[^\]]*\]\s*)?[–—:-]\s+(.+)$/)?.[1];
            const hint = packageLine(note ?? '');
            if (action !== 'authorize' && hint && hint.length <= 140 && !/[/<>{}]/.test(hint))
                item.hint = title(hint);
            const target = title(root!.replace(/[-_:]/g, ' '));
            if (argument && target.length < 22) {
                if (action === 'onboard' || action === 'setup') item.label = 'Set up ' + target;
                if (action === 'connect') item.label = 'Connect ' + target;
            }
            return [item];
        })
        .sort((a, b) => a.order - b.order);
    // If several services offer "Sign in", make the targets unambiguous.
    return steps.map((step) => {
        if (steps.filter((s) => s.label === step.label).length === 1) return step;
        const command = step.command
            .slice(1)
            .split(/[ :_-]/)
            .map(title)
            .join(' ');
        return { ...step, label: command };
    });
}

/** Only interpret action names the loaded package actually offers. Original
 * notices remain in the chat. No notice or README can initiate an action. */
export function setupReply(text: string, actions: readonly SetupAction[]) {
    let next: string | undefined;
    // A cancelled dialog often echoes a terminal command. Keep the original
    // in the report and refer to the existing button in this view.
    if (
        /^cancel(?:led|ed)\.\s+you can run \x60?\/[\w:-]+(?: \w+)?\x60? (?:again|whenever)\b/i.test(
            text,
        ) &&
        actions.some((a) => text.includes(a.command + ' ') || text.includes(a.command + '\x60'))
    )
        return { text: 'Cancelled. You can try again whenever you’re ready.', next };
    const display = text.replace(
        /(^|[.!?:]\s+)(run|use|type|enter)\s+[`]?\/(\w[\w:-]*(?: [\w-]+)?)[`]?(?=[,.;!)\n]|$|\s+(?:to|then|in|for)\b)/gim,
        (whole, prefix: string, verb: string, part: string) => {
            const step = actions.find((a) => a.command === '/' + part);
            if (!step) return whole;
            next ??= step.command;
            return (
                prefix + (verb[0] === verb[0]?.toUpperCase() ? 'Choose ' : 'choose ') + step.label
            );
        },
    );
    // A long diagnostic often ends with a short retry instruction. Keep the
    // original report under Instructions, with the same wording in the chat.
    const suggested = actions.find((a) => a.command === next);
    if (suggested && display.length > 320)
        return {
            text:
                'The extension suggests another step. Choose ' +
                suggested.label +
                ' and try again. Open Instructions and commands for the full report.',
            next,
        };
    return { text: display, next };
}

/** A draft the user can edit. Never send instructions supplied by the package. */
export function exampleDraft(label: string, packageName: string) {
    return (
        'Show me a simple example of using ' +
        label +
        ' from ' +
        packageName +
        '. Explain what it needs first. Don’t make any changes or send anything.'
    );
}

export const toolLabel = (word: string) =>
    title(
        word
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/[_.:-]+/g, ' ')
            .trim(),
    );
