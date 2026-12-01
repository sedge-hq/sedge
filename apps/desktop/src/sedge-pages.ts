// Where `/sedge`'s dashboard tabs are in the app, and whether a notice is laid out in columns.
// No NSH imports, so the tests can run it.

/** Where each dashboard tab is in the app. */
export function tabPage(
    tab: string,
    agent?: string,
): { screen: string; tab?: string; agent?: string } {
    if (tab === 'agents') return agent ? { screen: 'agent', agent } : { screen: 'overview' };
    if (tab === 'memory') return { screen: 'memory' };
    const tabs: Record<string, string> = {
        '': 'Inbox',
        inbox: 'Inbox',
        runs: 'Runs',
        outbox: 'Outbox',
        timers: 'Timers',
        logs: 'Logs',
    };
    return { screen: 'activity', tab: tabs[tab] ?? 'Inbox' };
}

/** Whether `text` is laid out in columns with runs of spaces, which a proportional font misaligns. */
export const isAligned = (text: string) =>
    text.split('\n').filter((line) => /\S {2,}\S/.test(line)).length >= 2;
