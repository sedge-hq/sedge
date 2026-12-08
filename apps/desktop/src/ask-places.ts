// Where an Ask sedge conversation belongs: the app, dashboard or workflow it was beside. Each message
// from an Ask sedge panel starts with the context the panel adds ("[Context: the app "To do" (todo)
// …]"), so a chat's first message says where it was, and opening it from history goes back there.

import { splitPointed } from './point';

/** The context an Ask sedge panel puts before each message, which the panel doesn't show. */
export const ASK_CONTEXT = /^\[(On the |Context: )[\s\S]*?\]\n\n/;

export type AskPlace =
    | { kind: 'app'; name: string }
    | { kind: 'dashboard'; name: string }
    | { kind: 'workflows'; name: string | null };

/** The place a chat's first message was asked from, or null for an ordinary chat. */
export function askPlace(first: string | null | undefined): AskPlace | null {
    if (!first) return null;
    const app = /^\[Context: the app (?:"[^"\n]*" )?\(?([a-z0-9][a-z0-9-]*)\)? is open/.exec(first);
    if (app) return { kind: 'app', name: app[1]! };
    const board = /^\[Context: the dashboard "[^"\n]*" \(([a-z0-9][a-z0-9-]*)\) is open/.exec(
        first,
    );
    if (board) return { kind: 'dashboard', name: board[1]! };
    const flow = /^\[On the Workflows screen, (?:"([^"\n]+)" is open|no workflow open)/.exec(first);
    if (flow) return { kind: 'workflows', name: flow[1] ?? null };
    return null;
}

/** The key of that place's Ask sedge panel (its chat, typed text and attachments). */
export const placeKey = (place: AskPlace) =>
    place.kind === 'workflows' ? 'workflows' : `${place.kind}:${place.name}`;

/** What was asked, without the context or the parts pointed at: for a chat's title and its bubble. */
export const withoutContext = (text: string) => splitPointed(text.replace(ASK_CONTEXT, '')).rest;

/** The parts of the page a message pointed at, as chip words (point.ts). */
export const pointedLabels = (text: string) => splitPointed(text.replace(ASK_CONTEXT, '')).labels;

/** Whether a chat's file shows it saved `name` with `tool` (a call with that tool and name). */
export const savedIn = (text: string, tool: string, name: string) =>
    text.includes(`"${tool}"`) &&
    new RegExp(`"name"\\s*:\\s*"${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(text);
