import { defineSignal, field } from '@sedge-hq/kit';

const local = (url: URL) =>
    url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

function website(input: string) {
    const text = input.trim();
    const url = URL.parse(/^[a-z][\w+.-]*:\/\//i.test(text) ? text : 'https://' + text);
    if (
        !url ||
        !url.hostname ||
        url.username ||
        url.password ||
        url.search ||
        (url.protocol !== 'https:' && !local(url))
    ) {
        throw new Error(
            'Enter an HTTPS website address without a login or query string, like example.org.',
        );
    }
    url.hash = '';
    return url;
}

/** Read only the HTTP status. Share a single time limit across the whole redirect chain. */
async function responseStatus(site: URL, stop: AbortSignal) {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(15_000)]);
    let url = site;
    for (let redirects = 0; redirects <= 5; redirects++) {
        const response = await fetch(url, { signal, redirect: 'manual', credentials: 'omit' });
        await response.body?.cancel();
        if (![301, 302, 303, 307, 308].includes(response.status)) return response.status;
        const location = response.headers.get('location');
        const next = location && URL.parse(location, url.href);
        if (
            !next ||
            next.username ||
            next.password ||
            (next.protocol !== 'https:' && (!local(next) || next.origin !== site.origin))
        )
            return response.status;
        url = next;
    }
    return undefined;
}

interface Outage {
    failures: number;
    since: number;
    reported: boolean;
}

export default defineSignal({
    name: 'uptime',
    summary: 'website outages and recoveries as seen from this computer',
    settings: {
        url: field.text(
            'Public website or page, like example.org. Leave out passwords and query strings.',
        ),
        events: field.optional(
            field.oneOf(
                ['Outages and recoveries', 'Outages only', 'Recoveries only'],
                'By default you hear when the site goes down and when it comes back.',
            ),
        ),
        failures: field.optional(
            field.number('Consecutive failed checks before reporting an outage. Defaults to 2.'),
        ),
        minutes: field.optional(field.number('Minutes between checks. Defaults to 5.')),
    },
    validate({ url, failures = 2, minutes = 5 }) {
        website(url);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
            throw new Error('Choose a whole number of minutes between 1 and 1440.');
        if (!Number.isInteger(failures) || failures < 1 || failures > 100)
            throw new Error('Choose 1 to 100 failed checks in a row.');
    },
    every: ({ minutes }) => (minutes ?? 5) * 60_000,
    async check({ url, failures = 2, events }, kit) {
        const site = website(url);
        const host = site.host;
        const saved = await kit.memo.get('outage');
        const previous: Outage | undefined = saved ? JSON.parse(saved) : undefined;
        const status = await responseStatus(site, kit.signal).catch(() => undefined);
        if (kit.signal.aborted) return [];
        if (status && status >= 200 && status < 300) {
            if (previous) await kit.memo.set('outage', '');
            kit.status(host + ' is online');
            if (!previous?.reported || events === 'Outages only') return [];
            return [
                {
                    text: host + ' is back online.',
                    details: {
                        event: 'up',
                        host,
                        status,
                        downFor: Math.max(0, Math.round((Date.now() - previous.since) / 60_000)),
                    },
                },
            ];
        }
        const reason = status ? 'HTTP ' + status : 'No response';
        if (previous?.reported) {
            kit.status(host + ' is still unavailable. ' + reason);
            return [];
        }
        const count = (previous?.failures ?? 0) + 1;
        const reported = count >= failures;
        await kit.memo.set(
            'outage',
            JSON.stringify({ failures: count, since: previous?.since ?? Date.now(), reported }),
        );
        kit.status(
            host +
                ' · ' +
                reason +
                (reported ? '' : ' (' + count + ' of ' + failures + ' failed checks)'),
        );
        if (!reported || events === 'Recoveries only') return [];
        return [
            {
                text: host + ' is unavailable from this computer. ' + reason + '.',
                details: { event: 'down', host, ...(status ? { status } : {}), failures: count },
            },
        ];
    },
});
