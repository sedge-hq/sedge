// Window-wide UI state the screens share: which screen shows, and whether the sidebar is open.
import { signal } from 'nsh';
import { config } from './config';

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
/**
 * Height of a screen's top bar: on macOS the hidden title bar's area, which the traffic lights sit
 * in; under a system title bar just a header.
 */
export const BAR = config.hiddenTitleBar ? 52 : 44;
