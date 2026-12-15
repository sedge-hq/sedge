// `/sedge`'s commands as data: the TUI prints them as aligned text (formatSedgeHelp) and the
// desktop app draws them as a table, so the two can't drift apart. No imports, so either can load it.

export type SedgeHelpRow = readonly [command: string, description: string];
export type SedgeHelpGroup = {
    readonly heading: string | null;
    readonly rows: ReadonlyArray<SedgeHelpRow>;
};

/** The dashboard's tabs, `/sedge <tab> [agent]`. */
export const SEDGE_TABS = [
    'agents',
    'inbox',
    'runs',
    'outbox',
    'timers',
    'memory',
    'logs',
] as const;

export const SEDGE_HELP = {
    title: 'sedge commands',
    groups: [
        {
            heading: 'Look',
            rows: [
                ['/sedge', 'Open the dashboard'],
                [
                    '/sedge <tab> [agent]',
                    `Open the dashboard on a tab (${SEDGE_TABS.join(', ')}), for one agent if you name it`,
                ],
                ['/sedge setup', 'Choose a model, set approval defaults and try a first message'],
                ['/sedge status', "Show sedge's version and what it's working on"],
                [
                    '/sedge starters',
                    'Pick an app, dashboard or workflow to make; its prompt goes in the box',
                ],
            ],
        },
        {
            heading: 'Give work',
            rows: [
                ['/sedge run <task>', "Run a task in the background; you're told when it's done"],
                ['/sedge tell <agent> <task>', 'Give a task to one agent'],
            ],
        },
        {
            heading: 'Answer requests',
            rows: [
                [
                    '/sedge approve <id>',
                    'Allow an action an agent is waiting on (the id is in its notice)',
                ],
                [
                    '/sedge deny <id>',
                    'Refuse an action an agent is waiting on; it tries another way',
                ],
            ],
        },
        { heading: null, rows: [['/sedge stop', 'Stop sedge once its current task finishes']] },
    ] satisfies ReadonlyArray<SedgeHelpGroup>,
    example: 'For example: /sedge tell reviewer check my open pull requests',
} as const;

/** The help as aligned text for a terminal: commands in a column, descriptions wrapped at `width`. */
export function formatSedgeHelp(width = 98): string {
    const column = 28;
    const indent = ' '.repeat(2 + column);
    const lines: string[] = [SEDGE_HELP.title];
    for (const group of SEDGE_HELP.groups) {
        lines.push('');
        if (group.heading) lines.push(group.heading);
        for (const [command, description] of group.rows) {
            const words = description.split(' ');
            let line = `  ${command.padEnd(column)}`;
            let empty = true;
            for (const word of words) {
                if (!empty && line.length + 1 + word.length > width) {
                    lines.push(line);
                    line = indent;
                    empty = true;
                }
                line += (empty ? '' : ' ') + word;
                empty = false;
            }
            lines.push(line);
        }
    }
    lines.push('', SEDGE_HELP.example);
    return lines.join('\n');
}
