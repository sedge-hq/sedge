// Window-wide UI state the screens share: which screen shows, and whether the sidebar is open.
import { signal } from 'nsh';
import { config } from './config';

export type Screen =
    | 'conversations'
    | 'chat'
    | 'channels'
    | 'signals'
    | 'workflows'
    | 'memory'
    | 'settings'
    | 'connectors'
    | 'configuration'
    | 'activity'
    | 'models'
    | 'agent'
    | 'manual'
    | 'overview'
    | 'browser'
    // Every app and dashboard, as a grid (screens/apps-page.tsx).
    | 'apps'
    // Every agent, as tiles (screens/agents-page.tsx).
    | 'agents'
    // An app in a tab of its own, and a dashboard (apps.ts).
    | `app:${string}`
    | `dashboard:${string}`;
export const screen = signal<Screen>('chat');
export const sidebarOpen = signal(true);
export const hasTabStrip = signal(false);
/** Every background thread can have its own tab. */
export const selectedThread = signal('main');
export const agentThread = (name: string) => (name === 'main' ? 'main' : `agent:${name}`);
export function talkTo(name: string) {
    selectedThread.set(agentThread(name));
    screen.set('conversations');
}
/** Bumped when a new chat starts, from wherever: the chat's composer takes the cursor. */
export const newChats = signal(0);
/**
 * Height of a screen's top bar: on macOS the hidden title bar's area, which the traffic lights sit
 * in; under a system title bar just a header.
 */
export const BAR = config.hiddenTitleBar ? 52 : 44;
