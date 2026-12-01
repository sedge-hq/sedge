import { type Account, defineSignal, field, type Happening, type Kit, secret } from '@sedge-hq/kit';
import { numeric, pickHtml, pickJson } from './pick';
import { accountSetting, clip, headersFor, parsed, refusedIf, tokenOf, withToken } from './request';
import { pageText } from './text';

/** A look that takes longer than this failed. */
const TIMEOUT = 30_000;
/** A whole answer kept to compare, at most. */
const KEEP = 20_000;
const SINGLE = 'value';

interface Pick {
    readonly name: string;
    readonly pick: string | undefined;
}

/** `fields` as names and picks ("price = .price"), or the one `select`. */
export const picksOf = (select: string | undefined, fields: ReadonlyArray<string> | undefined) => {
    if (!fields?.length) return [{ name: SINGLE, pick: select }];
    return fields.map((line): Pick => {
        const match = /^\s*([A-Za-z_][\w-]*)\s*=\s*(\S.*)$/.exec(line);
        if (!match) throw new Error(`A field is "name = selector or path"; "${line}" isn't.`);
        return { name: match[1]!, pick: match[2]!.trim() };
    });
};

/** JSON answers are read by path, anything else as HTML by CSS selector. */
export const readValues = (
    body: string,
    type: string | null,
    picks: ReadonlyArray<Pick>,
): Record<string, unknown> => {
    const declared = type?.includes('json') === true;
    const json =
        declared || (!type?.includes('html') && /^\s*[[{]/.test(body)) ? parsed(body) : body;
    const values: Record<string, unknown> = {};
    if (declared || typeof json !== 'string') {
        for (const { name, pick } of picks) {
            const value = pick === undefined ? json : pickJson(json, pick);
            if (value === undefined) throw new Error(`nothing at ${pick} in the answer`);
            values[name] = typeof value === 'string' ? numeric(value) : value;
        }
        return values;
    }
    const selected = picks.filter((p) => p.pick !== undefined);
    const texts = pickHtml(
        body,
        selected.map((p) => p.pick!),
    );
    for (const { name, pick } of picks) {
        if (pick === undefined) {
            values[name] = clip(pageText(body), 2_000);
            continue;
        }
        const text = texts[selected.findIndex((p) => p.name === name)];
        if (text === undefined) throw new Error(`nothing on the page matches ${pick}`);
        values[name] = numeric(text);
    }
    return values;
};

/** A value for the text: numbers as they are, text in quotes. */
const show = (value: unknown) =>
    typeof value === 'number' ? String(value) : clip(JSON.stringify(value) ?? 'nothing', 300);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const minutesSince = (since: number) => Math.max(1, Math.round((Date.now() - since) / 60_000));

interface Settings {
    readonly url: string;
    readonly select?: string | undefined;
    readonly fields?: ReadonlyArray<string> | undefined;
    readonly method?: 'GET' | 'POST' | undefined;
    readonly body?: string | undefined;
    readonly headers?: ReadonlyArray<string> | undefined;
    readonly token?: string | undefined;
    readonly account?: Account | undefined;
    readonly failures?: number | undefined;
}

const look = async (
    s: Settings,
    token: string | undefined,
    picks: ReadonlyArray<Pick>,
    kit: Kit,
) => {
    const url = withToken(s.url, token);
    const headers = headersFor(s.headers, token, [s.url, s.body]);
    const body = s.body === undefined ? undefined : withToken(s.body, token);
    if (body !== undefined && !headers['content-type'] && /^\s*[[{]/.test(body)) {
        headers['content-type'] = 'application/json';
    }
    const response = await fetch(url, {
        method: s.method ?? (body === undefined ? 'GET' : 'POST'),
        headers,
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.any([kit.signal, AbortSignal.timeout(TIMEOUT)]),
    });
    if (!response.ok) {
        refusedIf(response.status, s);
        throw new Error(`${response.status} ${response.statusText}`.trim());
    }
    const text = await response.text();
    if (picks.some((p) => p.pick === undefined) && text.length > KEEP * 10) {
        throw new Error('the answer is large: pick a value in it with select');
    }
    return readValues(text, response.headers.get('content-type'), picks);
};

/** One look: what changed, and whether it went down or came back. */
export const check = async (s: Settings, kit: Kit): Promise<Array<Happening>> => {
    const picks = picksOf(s.select, s.fields);
    const where = new URL(withToken(s.url, '…')).host;
    const limit = s.failures ?? 3;
    const failed = Number((await kit.memo.get('failures')) ?? 0);
    // Before looking: an account that needs signing in again isn't the site being down.
    const token = await tokenOf(s);
    let now: Record<string, unknown>;
    try {
        now = await look(s, token, picks, kit);
    } catch (error) {
        if (kit.signal.aborted) return [];
        const reason = error instanceof Error ? error.message : String(error);
        const count = failed + 1;
        await kit.memo.set('failures', String(count));
        if (count === 1) await kit.memo.set('failingSince', String(Date.now()));
        kit.status(`can't read ${where} (${count} in a row): ${reason}`);
        if (limit <= 0 || count !== limit) return [];
        return [
            {
                text: `${where} is down: ${reason} (${count} failed looks in a row).`,
                details: { event: 'down', url: s.url, error: reason, failures: count },
            },
        ];
    }
    const found: Array<Happening> = [];
    const single = picks.length === 1 && picks[0]!.name === SINGLE;
    const shown = single ? now[SINGLE] : now;
    if (limit > 0 && failed >= limit) {
        const since = Number((await kit.memo.get('failingSince')) ?? Date.now());
        found.push({
            text: `${where} is back after ${minutesSince(since)} min.`,
            details: { event: 'up', url: s.url, value: shown, downFor: minutesSince(since) },
        });
    }
    if (failed > 0) await kit.memo.set('failures', '0');
    const saved = await kit.memo.get('values');
    await kit.memo.set('values', JSON.stringify(now));
    kit.status(
        single
            ? `${where}: ${show(now[SINGLE])}`
            : `${where}: ${picks.map((p) => `${p.name} ${show(now[p.name])}`).join(', ')}`,
    );
    // The first look only learns the values.
    if (saved === undefined) return found;
    const before = JSON.parse(saved) as Record<string, unknown>;
    const changed = picks.map((p) => p.name).filter((name) => !same(before[name], now[name]));
    if (changed.length === 0) return found;
    const label = single ? (s.select ? `${where} ${s.select}` : where) : where;
    found.push({
        text: single
            ? `${label} changed: ${show(before[SINGLE])} → ${show(now[SINGLE])}.`
            : `${label} changed: ${changed.map((name) => `${name} ${show(before[name])} → ${show(now[name])}`).join(', ')}.`,
        details: single
            ? { event: 'changed', url: s.url, value: now[SINGLE], previous: before[SINGLE] }
            : {
                  event: 'changed',
                  url: s.url,
                  value: now,
                  previous: Object.fromEntries(picks.map((p) => [p.name, before[p.name]])),
                  changed,
              },
    });
    return found;
};

/** A value on a page or from an API: a price, a stock level, a count, a status. */
export default defineSignal({
    name: 'web-value',
    summary:
        'a value on a web page or from a JSON API (a price, a stock count, a status) that changes, and the site going down',
    settings: {
        url: field.text('The page or API to read. {token} stands for the token.'),
        select: field.optional(
            field.text(
                'What to read: a CSS selector on a page (.price, #stock, meta[itemprop="price"]@content for an attribute), or a path into JSON (data.price, items[0].name). Default: the whole answer.',
            ),
        ),
        fields: field.optional(
            field.list(
                'Several values instead of one, each as "name = selector or path" (price = .price, stock = .availability).',
            ),
        ),
        method: field.optional(
            field.oneOf(['GET', 'POST'], 'GET, or POST to send a body. Default: POST with a body.'),
        ),
        body: field.optional(
            field.text(
                'What to send, for a JSON or GraphQL API: {"query": "…"}. {token} stands for the token.',
            ),
        ),
        headers: field.optional(
            field.list('Headers to send, each as "Name: value". {token} stands for the token.'),
        ),
        token: field.optional(
            secret(
                'A token for the API: sent as "Authorization: Bearer <token>", or wherever {token} appears.',
            ),
        ),
        account: accountSetting(true),
        minutes: field.optional(field.number('How often to look, in minutes. Default: 10.')),
        failures: field.optional(
            field.number(
                'Say it is down after this many failed looks in a row, and when it is back. Default: 3; 0 never.',
            ),
        ),
    },
    every: ({ minutes }) => Math.max(minutes ?? 10, 0.001) * 60_000,
    check,
});
