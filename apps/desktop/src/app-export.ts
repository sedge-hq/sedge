// What an app's bar shows and exports, as plain functions (no nsh: tested as they are). The panels
// that show them are app-panels.tsx.
import { pageDocument } from './app-page';
import type { AppSnapshot, AppSource } from './apps';
import { UI_SDK_CSS, UI_SDK_JS } from './ui-sdk.gen';

/** "3 min. ago", "yesterday". */
export const ago = (at: number) => {
    const s = Math.round((Date.now() - at) / 1000);
    if (s < 45) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min. ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} hr. ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
};

/** "Today at 3:49 PM", "Dec 6 at 9:02 AM". */
export const when = (at: number) => {
    const date = new Date(at);
    const today = new Date();
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (date.toDateString() === today.toDateString()) return `Today at ${time}`;
    const yesterday = new Date(today.getTime() - 86_400_000);
    if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${time}`;
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`;
};

/** When anything the app shows last changed: a record, a source, or its page. */
export const lastUpdate = (snapshot: AppSnapshot | undefined) => {
    if (!snapshot) return undefined;
    const times = [
        snapshot.page ?? 0,
        ...snapshot.records.map((r) => r.updatedAt),
        ...Object.values(snapshot.sources).map((s) => s.at ?? 0),
    ];
    const latest = Math.max(0, ...times);
    return latest || undefined;
};

/** What a source is, in a line, and how it stays current. */
export const describeSource = (source: AppSource): { what: string; how: string } => {
    switch (source.kind) {
        case 'mcp':
            return {
                what: `${source.server} › ${source.tool}`,
                how: `Asked every ${source.every} while the app is open`,
            };
        case 'signal':
            return { what: `The signal ${source.signal}`, how: 'Live: each event as it comes in' };
        case 'inbox':
            return {
                what: source.source ? `What came in from ${source.source}` : 'What came in',
                how: 'Live: each event as it comes in',
            };
        case 'outbox':
            return {
                what: source.thread ? `What sedge sent in ${source.thread}` : 'What sedge sent you',
                how: 'Live: each message as it goes',
            };
        case 'runs':
            return {
                what: source.workflow ? `Runs of the workflow ${source.workflow}` : 'Workflow runs',
                how: 'Live: each step as it runs',
            };
        case 'state':
            return {
                what: source.names?.length
                    ? `Named values ${source.names.join(', ')}`
                    : 'Named values',
                how: 'Live: whenever one changes',
            };
        case 'records':
            return { what: `The records of ${source.app}`, how: 'Live: whenever one changes' };
    }
};

const csvCell = (value: unknown) => {
    const text =
        value === undefined || value === null
            ? ''
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value as string | number | boolean);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The records as CSV: one column per field any record has, then when each was made and changed. */
export const recordsCsv = (records: AppSnapshot['records']) => {
    const fields = [...new Set(records.flatMap((r) => Object.keys(r.data)))];
    const head = ['id', ...fields, 'createdAt', 'updatedAt'];
    const rows = records.map((r) => [
        r.id,
        ...fields.map((f) => r.data[f]),
        new Date(r.createdAt).toISOString(),
        new Date(r.updatedAt).toISOString(),
    ]);
    return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
};

/**
 * A copy of the page that opens in any browser: what it showed, with its records and sources as
 * they were, and nothing it can change.
 */
export const pageCopy = (name: string, title: string, html: string, snapshot: AppSnapshot) => {
    const state = {
        records: snapshot.records.map((r) => ({
            id: r.id,
            ...r.data,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
        })),
        sources: snapshot.sources,
    };
    const frozen = `<script>window.nsh={postMessage(m){var x=JSON.parse(m);if(x.kind==='call')setTimeout(function(){postMessage(JSON.stringify({kind:'answer',id:x.id,error:'This is a copy of the app: open it in sedge to change it.'}))},0)}};
addEventListener('DOMContentLoaded',function(){var dark=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';postMessage(JSON.stringify({kind:'hello',app:${JSON.stringify({ name, title })}}));postMessage(JSON.stringify({kind:'theme',theme:dark}));postMessage(JSON.stringify({kind:'view',view:'page',size:{width:innerWidth,height:innerHeight}}));postMessage(JSON.stringify({kind:'state',state:${JSON.stringify(state).replace(/</g, '\\u003c')}}))});</script>`;
    return pageDocument({
        html,
        app: { name, title },
        theme: 'light',
        view: 'page',
        own: false,
        uiSdk: { js: UI_SDK_JS, css: UI_SDK_CSS },
    }).replace('<head>', `<head>${frozen}`);
};
