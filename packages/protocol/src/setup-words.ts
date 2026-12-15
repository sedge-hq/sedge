import { OFFICIAL_KINDS, officialKind, searchConnectors } from './connector-catalog';
import type { ConnectionInfo, KindInfo } from './index';

// What setting sedge up is described as, and how it's put together, shared by the tools of the chat's
// agent (which the user confirms on the spot) and of the daemon's agents (which wait for an approval).

/** The official packages of channels and signals, each `@sedge-hq/<name>`. */
export const OFFICIAL = new Set(OFFICIAL_KINDS.map((k) => k.package));

/** Resolve either the short package name or any one of the connectors it includes. */
export const packageSpec = (name: string) => {
    const short = OFFICIAL.has(name) ? name : officialKind(name)?.package;
    return short ? '@sedge-hq/' + short : name;
};

/** What a package is, for the user to say yes to: an official one, a folder's, or a community one. */
export const installWords = (spec: string) => {
    if (spec.startsWith('@sedge-hq/'))
        return 'An official package of channels and signals, from sedge.';
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('~'))
        return 'A package folder on this machine. Its code runs inside the sedge daemon with your rights.';
    return `A community package: sedge didn't write or review it, and its code runs inside the sedge daemon with your rights. Look at it first: https://www.npmjs.com/package/${spec.replace(/@[^@/]*$/, '')}`;
};

export const describeKind = (kind: KindInfo) =>
    [
        `- ${kind.name} (${kind.origin}): ${kind.summary}`,
        ...kind.fields.map(
            (field) =>
                `    ${field.name}${field.choices ? ' (choose ' + field.choices.join(' or ') + ')' : field.input ? ' (' + { flag: 'true or false', number: 'number', list: 'list of text values' }[field.input] + ')' : ''}${field.secret ? ' (secret: leave it out, the user types it)' : ''}${field.account ? ` (an account's name, signed in to with ${[...field.account.map((p) => p.name), ...(field.anyProvider ? ['any provider (sign_in with custom for your own)'] : [])].join(' or ')}: sign_in first${field.instead ? `; instead of ${field.instead}, so give one of the two` : ''})` : ''}${field.optional ? ' (optional)' : ''}: ${field.description}`,
        ),
        ...(kind.actions ?? []).map(
            (action) =>
                `    can ${action.name}, when the daemon's agent asks (act): ${action.description}`,
        ),
    ].join('\n');

export interface ReactionWords {
    readonly send?: string | undefined;
    readonly set?: Readonly<Record<string, unknown>> | undefined;
    readonly run?: string | undefined;
    readonly wake?: boolean | undefined;
}

export const describeReaction = (reaction: ReactionWords) =>
    [
        ...(reaction.set
            ? [
                  `sets ${Object.entries(reaction.set)
                      .map(([k, v]) => `${k} = ${JSON.stringify(v)}`)
                      .join(', ')}`,
              ]
            : []),
        ...(reaction.send ? [`sends "${reaction.send}"`] : []),
        ...(reaction.run ? [`runs \`${reaction.run}\``] : []),
        reaction.wake ? 'and wakes the agent' : 'and wakes nobody',
    ].join(', ');

export const describeConnection = (connection: ConnectionInfo) =>
    [
        `- ${connection.name} (${connection.kind}): ${connection.status}`,
        ...(connection.instruction ? [`    when it fires: ${connection.instruction}`] : []),
        ...(connection.match ? [`    only events matching: ${connection.match}`] : []),
        ...(connection.ignore ? [`    ignoring events matching: ${connection.ignore}`] : []),
        ...(connection.when ? [`    only when: ${connection.when}`] : []),
        ...(connection.throttle ? [`    at most one event per: ${connection.throttle}`] : []),
        ...(connection.batch ? [`    batched: ${connection.batch}`] : []),
        ...(connection.debounce
            ? [
                  `    debounced: once quiet for ${connection.debounce}, with ${connection.keep === 'all' ? 'every event of the burst' : 'its last event'}`,
              ]
            : []),
        ...(connection.per ? [`    windows per: ${connection.per}`] : []),
        ...(connection.changes ? [`    only when ${connection.changes} changes`] : []),
        ...(connection.triage ? ['    triaged by a cheap model first'] : []),
        ...(connection.labels?.length
            ? [
                  `    labelled: ${connection.labels.join(', ')}${connection.wakeOn?.length ? ` (wakes on ${connection.wakeOn.join(', ')})` : ''}`,
              ]
            : []),
        ...(connection.remember ? [`    remembers its value as state.${connection.remember}`] : []),
        ...(connection.reaction ? [`    by itself: ${describeReaction(connection.reaction)}`] : []),
        ...(connection.thread === 'own' ? ['    handled in a conversation of its own'] : []),
        ...(connection.thread === 'each' ? ['    each event handled in a fresh conversation'] : []),
        ...(connection.once
            ? ['    turns itself off after the first event that gets through']
            : []),
        ...(connection.until
            ? [`    turns itself off at ${new Date(connection.until).toLocaleString()}`]
            : []),
    ].join('\n');

export const describeOptions = (options: {
    match?: string;
    ignore?: string;
    when?: string;
    throttle?: string;
    batch?: string;
    debounce?: string;
    keep?: 'last' | 'all';
    per?: string;
    changes?: string;
    triage?: boolean;
    labels?: ReadonlyArray<string>;
    wakeOn?: ReadonlyArray<string>;
    remember?: string;
    once?: boolean;
    until?: string;
    thread?: 'own' | 'each';
    reaction?: ReactionWords;
}) => [
    ...(options.reaction ? [`· by itself: ${describeReaction(options.reaction)}`] : []),
    ...(options.thread === 'own' ? ['· handled in a conversation of its own'] : []),
    ...(options.thread === 'each' ? ['· each event handled in a fresh conversation'] : []),
    ...(options.once ? ['· turns itself off after the first event that gets through'] : []),
    ...(options.until ? [`· turns itself off: ${options.until}`] : []),
    ...(options.match ? [`· only events matching: ${options.match}`] : []),
    ...(options.ignore ? [`· ignoring events matching: ${options.ignore}`] : []),
    ...(options.when ? [`· only when: ${options.when}`] : []),
    ...(options.throttle ? [`· at most one event per: ${options.throttle}`] : []),
    ...(options.batch ? [`· batched: ${options.batch}`] : []),
    ...(options.debounce
        ? [
              `· once quiet for ${options.debounce}, wakes with ${options.keep === 'all' ? 'every event of the burst' : 'its last event'}`,
          ]
        : []),
    ...(options.per ? [`· windows per: ${options.per}`] : []),
    ...(options.changes ? [`· only when ${options.changes} changes`] : []),
    ...(options.triage ? ['· triaged by a cheap model first'] : []),
    ...(options.labels?.length ? [`· labelled: ${options.labels.join(', ')}`] : []),
    ...(options.wakeOn?.length ? [`· wakes on: ${options.wakeOn.join(', ')}`] : []),
    ...(options.remember
        ? [`· remembers its value as state.${options.remember}, waking nobody`]
        : []),
];

/** What each of a signal's options does, for the model that fills them in. */
export const OPTION_HELP = {
    match: 'For a signal: only events whose text matches this regular expression (any case), e.g. "fail|error".',
    ignore: 'For a signal: drop events whose text matches this regular expression (any case).',
    when: 'For a signal: only events that meet this condition on their details, like "temperature > 30 and room = kitchen" or "payload.moisture < 30". Fields are paths into the event\'s details (see what it reports); operators =, !=, >, >=, <, <=, contains; and/or. `text` is the event\'s text.',
    throttle:
        'For a signal that repeats (an alarm, a sensor over a limit): after an event gets through, drop the next ones for this long (10m, 1h).',
    batch: 'For a signal that fires often: hold events this long after the first (30s, 5m, 1h) and hand them to the agent together, in one run.',
    debounce:
        'For a signal that comes in bursts (a folder being edited, a sensor settling): wait until it has been quiet this long (20s, 2m), then wake the agent once, with the last event of the burst (or all of them with keep: all). Not with batch. Tell the instruction to look at the current state, since earlier events are left out.',
    keep: 'With debounce: hand over the last event of a burst (default) or all of them.',
    per: "A path into the event's details (topic, path, payload.room) that splits the signal: throttle, debounce and changes apply to each value apart, so one sensor's alarm doesn't quiet another's.",
    changes:
        'For a signal that repeats the same value (a door sensor saying closed every second): only events whose value at this path (payload.state, or text) differs from the last one.',
    triage: 'For a signal whose events mostly need nothing: a cheap model reads each event (or batch) with the instruction first, and the agent wakes only when it should. Costs a little per event, far less than a run.',
    labels: 'For a signal: labels the cheap triage model picks one of for each event, like ["person", "vehicle", "nothing"]. Turns triage on; the agent and the inbox see each label.',
    remember:
        "For a signal that reports a state rather than news (a mode switch, a sensor's latest reading): keep its latest value as this named value, readable in other signals' conditions as state.<name>, instead of waking the agent.",
    wakeOn: 'With labels: wake the agent only for events labelled one of these, like ["person", "vehicle"]; the rest are skipped without asking the model.',
    once: 'For a signal the user wants once ("tell me when the kettle is back"): it turns itself off after the first event that gets through.',
    until: 'For a signal the user wants for a while ("watch the deploy for an hour"): it turns itself off then, given as a delay from now (1h, 3d) or an ISO date-time.',
    thread: "For a busy signal: `own` handles its events in a conversation of their own, so they don't crowd its agent's conversation; `each` gives every event a fresh conversation, so one isn't judged by the last (a camera clip, a support email). Memory is shared either way, and those conversations can pass news on with tell.",
    reaction:
        'For a signal whose reaction is always the same ("when the door opens, set door = open"; "when the backup fails, message me"): done by itself, with no model and no cost, the same every time. Nothing in the event can change it. Prefer it over waking the agent when the user\'s words fix the reaction.',
} as const;

const cleared = (value: unknown) =>
    value === '' || value === false || (Array.isArray(value) && value.length === 0);

/** Changes to a signal, a line each, for the user to say yes to. */
export const describeChanges = (changes: Readonly<Record<string, unknown>>) =>
    Object.entries(changes)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) =>
            key === 'reaction' && value
                ? `· by itself: ${describeReaction(value as ReactionWords)}`
                : key === 'enabled'
                  ? `· ${value ? 'turn it on' : 'turn it off'}`
                  : cleared(value)
                    ? `· ${key}: (cleared)`
                    : `· ${key}: ${Array.isArray(value) ? value.join(', ') : JSON.stringify(value)}`,
        );

/** The same as UpdateSignal takes them: empty means cleared, `null`; `enabled: false` means off. */
export const signalChanges = (changes: Readonly<Record<string, unknown>>) =>
    Object.fromEntries(
        Object.entries(changes)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [
                key,
                key !== 'enabled' && key !== 'agent' && cleared(value) ? null : value,
            ]),
    );

/** The npm keyword that marks a package of channels and signals. */
const KEYWORD = 'sedge-kit';

interface NpmSearch {
    readonly objects: ReadonlyArray<{
        readonly package: {
            readonly name: string;
            readonly version: string;
            readonly description?: string;
            readonly publisher?: { readonly username?: string };
            readonly links?: { readonly npm?: string };
        };
    }>;
}

/** Look locally first. Only an explicit npm: search sends words to the public registry. */
export const findPackages = async (query = ''): Promise<string> => {
    if (!/^npm:/i.test(query.trim())) {
        const matches = searchConnectors(query);
        const help =
            'Use npm:<words> to search community packages on npm. That sends those words to the public registry.';
        if (!matches.length) return 'No official channel or signal matches. ' + help;
        return [
            'Official connectors. Install the package once, then connect the named channel or signal.',
            ...matches.map(
                (k) => '- ' + k.name + ' (' + k.type + ', @sedge-hq/' + k.package + ') ' + k.line,
            ),
            help,
        ].join('\n');
    }
    query = query.trim().slice(4).trim();
    const url = new URL('https://registry.npmjs.org/-/v1/search');
    url.searchParams.set('text', `keywords:${KEYWORD}${query ? ` ${query}` : ''}`);
    url.searchParams.set('size', '20');
    const found = await fetch(url, { signal: AbortSignal.timeout(6000) }).then(
        async (response) => (response.ok ? ((await response.json()) as NpmSearch) : undefined),
        () => undefined,
    );
    if (!found) return 'npm could not be searched just now. Try a local search without npm:.';
    if (found.objects.length === 0) {
        return `No packages${query ? ` for "${query}"` : ''} yet. Nothing fits? Write a signal and register it with create_signal.`;
    }
    return found.objects
        .map(({ package: pkg }) => {
            const official = pkg.name.startsWith('@sedge-hq/');
            return `- ${pkg.name}@${pkg.version}${official ? ' (official)' : ` (community, by ${pkg.publisher?.username ?? 'unknown'})`}: ${pkg.description ?? ''}\n  ${pkg.links?.npm ?? ''}`;
        })
        .join('\n');
};
