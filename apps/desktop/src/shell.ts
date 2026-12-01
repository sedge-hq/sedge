// Window-wide UI state the screens share: which screen shows, and whether the sidebar is open.
import { signal } from 'nsh';

export type Screen =
    | 'conversations'
    | 'chat'
    | 'connections'
    | 'memory'
    | 'settings'
    | 'connectors'
    | 'configuration'
    | 'activity'
    | 'models'
    | 'agent'
    | 'manual'
    | 'overview';
export const screen = signal<Screen>('chat');
export const sidebarOpen = signal(true);
/** Height of the top bar the traffic lights sit in (the hidden title bar's area). */
export const BAR = 52;
