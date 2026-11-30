/** The dashboard's tabs, in order. Apart from the dashboard, so the CLI can name them cheaply. */
export const TABS = ['agents', 'inbox', 'runs', 'outbox', 'timers', 'memory', 'logs'] as const;
export type Tab = (typeof TABS)[number];
