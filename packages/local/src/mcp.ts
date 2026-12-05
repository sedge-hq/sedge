import { defineSignal, field, type Happening, type Kit } from '@sedge-hq/kit';
import { createHash } from 'node:crypto';
import { clip } from './queue';

const KEEP = 20_000;
/** Item keys remembered, so a new item is told apart from one seen before. */
const REMEMBER = 2000;

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** The arguments as given: a JSON object, or nothing. */
export const parseArguments = (text: string | undefined): Record<string, unknown> => {
    if (text === undefined || text.trim() === '') return {};
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error(`arguments isn't JSON: ${text.slice(0, 80)}`);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        throw new Error('arguments must be a JSON object, like {"repo": "owner/name"}.');
    return parsed as Record<string, unknown>;
};

/**
 * The list in an answer: the answer itself when it's an array, or the one array inside it
 * (`{ "issues": [...] }`). Undefined when there's no single list.
 */
export const listIn = (value: unknown): ReadonlyArray<unknown> | undefined => {
    if (Array.isArray(value)) return value;
    if (typeof value !== 'object' || value === null) return undefined;
    const arrays = Object.values(value).filter(Array.isArray);
    return arrays.length === 1 ? arrays[0] : undefined;
};

const NAMES = ['id', 'key', 'url', 'uri', 'number', 'html_url', 'link'] as const;
const TITLES = ['title', 'name', 'subject', 'summary', 'text', 'message'] as const;

/** What tells an item apart from the others: its id (or url, number…), else its contents. */
export const itemKey = (item: unknown) => {
    if (typeof item === 'object' && item !== null) {
        for (const name of NAMES) {
            const value = (item as Record<string, unknown>)[name];
            if (typeof value === 'string' || typeof value === 'number') return `${name}:${value}`;
        }
    }
    return hash(JSON.stringify(item));
};

/** An item in a line or a few: its title (and where it is), else its JSON. */
const itemText = (item: unknown) => {
    if (typeof item === 'string') return item;
    if (typeof item === 'object' && item !== null) {
        const record = item as Record<string, unknown>;
        const title = TITLES.map((name) => record[name]).find((v) => typeof v === 'string');
        const link = ['html_url', 'url', 'link']
            .map((n) => record[n])
            .find((v) => typeof v === 'string');
        if (typeof title === 'string') return link ? `${title} (${String(link)})` : title;
    }
    return clip(JSON.stringify(item, null, 2), 2000);
};

const what = (server: string, tool?: string, resource?: string) =>
    tool ? `${server}/${tool}` : `${server} ${resource}`;

interface Look {
    readonly text: string;
    readonly value: unknown;
}

const look = async (
    kit: Kit,
    server: string,
    tool: string | undefined,
    resource: string | undefined,
    args: Record<string, unknown>,
): Promise<Look> => {
    if (tool) {
        const answer = await kit.mcp.call(server, tool, args);
        if (answer.isError)
            throw new Error(
                `${server}/${tool} failed: ${answer.text.slice(0, 300) || 'no reason given'}`,
            );
        return { text: answer.text, value: answer.structured ?? parseJson(answer.text) };
    }
    const text = await kit.mcp.read(server, resource!);
    return { text, value: parseJson(text) };
};

const parseJson = (text: string): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
};

/** Each item of the list that wasn't there before. The first look only learns them. */
const newItems = async (kit: Kit, label: string, found: Look): Promise<Array<Happening>> => {
    const items = listIn(found.value);
    if (!items)
        throw new Error(
            `${label} didn't answer with a list, so there are no items to tell apart: set report to "changes".`,
        );
    const saved = await kit.memo.get('seen');
    const seen = new Set<string>(saved ? (JSON.parse(saved) as Array<string>) : []);
    const keys = items.map(itemKey);
    // Keep the current ones first, so a long list doesn't push them out.
    await kit.memo.set(
        'seen',
        JSON.stringify([...new Set([...keys, ...seen])].slice(0, Math.max(REMEMBER, keys.length))),
    );
    kit.status(`${label}: ${items.length} items`);
    if (saved === undefined) return [];
    return items.flatMap((item, i) =>
        seen.has(keys[i]!)
            ? []
            : [{ text: `New from ${label}: ${itemText(item)}`, key: keys[i]!, details: item }],
    );
};

/** The whole answer, when it changed. The first look only learns it. */
const changed = async (kit: Kit, label: string, found: Look): Promise<Array<Happening>> => {
    const text = clip(found.text, KEEP);
    const before = await kit.memo.get('answer');
    await kit.memo.set('answer', text);
    kit.status(
        `${label}: looked ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    );
    if (before === undefined || before === text) return [];
    return [
        {
            text: `${label} answers something new:\n${text}`,
            key: hash(text),
            ...(found.value === undefined ? {} : { details: found.value }),
        },
    ];
};

/** One of your MCP servers, asked on a schedule. */
export default defineSignal({
    name: 'mcp',
    summary:
        "one of your MCP servers (from mcp.json), asked on a schedule: a tool's or a resource's answer that changes, or new items in a list it gives (issues, tickets, messages)",
    settings: {
        server: field.text("The MCP server's name in your mcp.json (github, linear, a database)."),
        tool: field.optional(
            field.text(
                'The tool to call, as the server names it (list_issues, search). Or give resource.',
            ),
        ),
        arguments: field.optional(
            field.text(
                'The tool\'s arguments, as a JSON object: {"repo": "owner/name", "state": "open"}.',
            ),
        ),
        resource: field.optional(
            field.text(
                "A resource's URI to read instead of calling a tool (file:///…, db://table/orders).",
            ),
        ),
        report: field.optional(
            field.oneOf(
                ['new', 'changes'],
                '"new": each item that appears in the list it answers (a new issue, ticket or message). "changes": the whole answer, when it changes. Default: new when it answers a list.',
            ),
        ),
        minutes: field.optional(field.number('How often to ask, in minutes. Default 5.')),
    },
    every: ({ minutes }) => (minutes && minutes > 0 ? minutes * 60_000 : 5 * 60_000),
    check: async ({ server, tool, arguments: given, resource, report }, kit) => {
        if ((tool === undefined) === (resource === undefined))
            throw new Error('Give either tool (a tool to call) or resource (a URI to read).');
        const label = what(server, tool, resource);
        const found = await look(kit, server, tool, resource, parseArguments(given));
        const mode = report ?? (listIn(found.value) ? 'new' : 'changes');
        return mode === 'new' ? newItems(kit, label, found) : changed(kit, label, found);
    },
});
