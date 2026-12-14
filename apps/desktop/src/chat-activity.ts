// Only the presentation changes. The live session owns every original command and result.
import { madeBy } from './made';
import type { Item } from './pi';

type Call = Extract<Item, { kind: 'tool' }>;
export type Activity = { kind: 'activity'; id: string; calls: Call[] };
export type ChatRow = Item | Activity;

/** Fold neighbouring agent calls. Keep messages, questions, failures, user commands
 * and saved work in their own rows. Empty assistant turns don't split a run of calls. */
export function chatRows(items: readonly Item[]): ChatRow[] {
    const rows: ChatRow[] = [];
    let group: Activity | undefined;
    for (const item of items) {
        if (
            item.kind === 'assistant' &&
            item.done &&
            !item.text &&
            !item.thinking &&
            !item.error &&
            item.stop !== 'aborted'
        )
            continue;
        if (
            item.kind !== 'tool' ||
            item.name === '!' ||
            item.input ||
            item.stopped ||
            item.state === 'error' ||
            madeBy(item)
        ) {
            group = undefined;
            rows.push(item);
            continue;
        }
        if (!group) {
            group = { kind: 'activity', id: 'activity:' + item.id, calls: [] };
            rows.push(group);
        }
        group.calls.push(item);
    }
    return rows;
}

const words: Record<string, [string, string, string]> = {
    read: ['Reading a file', 'Read a file', 'Read # files'],
    manual: ['Checking the manual', 'Checked the manual', 'Checked # references'],
    save_app: ['Saving the app', 'Saved an app', 'Saved # apps'],
    save_dashboard: ['Saving the dashboard', 'Saved a dashboard', 'Saved # dashboards'],
    save_workflow: ['Saving the workflow', 'Saved a workflow', 'Saved # workflows'],
    install: ['Installing a package', 'Installed a package', 'Installed # packages'],
    web_search: ['Searching the web', 'Searched the web', 'Searched the web # times'],
    codemode: ['Running a script', 'Ran a script', 'Ran # scripts'],
    apps: ['Checking apps', 'Checked apps', 'Checked apps # times'],
    app_records: ['Reading records', 'Read records', 'Read records # times'],
    web_fetch: ['Reading a page', 'Read a page', 'Read # pages'],
    browser: ['Using the browser', 'Used the browser', 'Took # browser steps'],
    bash: ['Running a command', 'Ran a command', 'Ran # commands'],
    edit: ['Editing a file', 'Made an edit', 'Made # edits'],
    write: ['Writing a file', 'Wrote a file', 'Wrote # files'],
    grep: ['Searching files', 'Searched files', 'Searched files # times'],
    find: ['Looking for files', 'Looked for files', 'Looked for files # times'],
    ls: ['Checking a folder', 'Checked a folder', 'Checked # folders'],
};

const wording = (name: string) => (Object.hasOwn(words, name) ? words[name] : undefined);

export function activityLabel(calls: readonly Pick<Call, 'name' | 'state'>[]) {
    const active = calls.findLast((c) => c.state === 'running');
    if (active) {
        const label = wording(active.name)?.[0] ?? 'Working';
        return calls.length === 1 ? label : `${label} · ${calls.length} steps`;
    }
    const kinds = new Map<string, number>();
    for (const { name } of calls) kinds.set(name, (kinds.get(name) ?? 0) + 1);
    const parts: string[] = [];
    let left = calls.length;
    for (const [name, n] of kinds) {
        const labels = wording(name);
        if (!labels) continue;
        parts.push(n === 1 ? labels[1] : labels[2].replace('#', String(n)));
        left -= n;
        if (parts.length === 2) break;
    }
    if (left) parts.push(`${left} ${parts.length ? 'more ' : ''}${left === 1 ? 'step' : 'steps'}`);
    return parts.join(' · ');
}
