import { defineSignal, field } from '@sedge-hq/kit';

interface Incident {
    id: string;
    name: string;
    status: string;
    impact?: string;
    shortlink?: string;
    updated_at?: string;
    incident_updates?: { id: string; body: string; created_at?: string }[];
}

/** A public Statuspage URL, including links to individual incidents. No API key or admin access. */
export function pageOrigin(value: string) {
    const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : 'https://' + value);
    if (
        url.username ||
        url.password ||
        (url.protocol !== 'https:' &&
            !(
                url.protocol === 'http:' &&
                ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
            ))
    )
        throw new Error('Use the public HTTPS link to the status page.');
    return url.origin;
}

/** Some status sites redirect the bare host to a www landing page, losing the API path. */
export function canonicalOrigin(origin: string, location: string | null) {
    if (!location || !URL.canParse(location, origin)) return;
    const from = new URL(origin);
    const to = new URL(location, origin);
    if (to.protocol !== from.protocol || to.port !== from.port || to.username || to.password)
        return;
    if (from.hostname === 'www.' + to.hostname || to.hostname === 'www.' + from.hostname)
        return to.origin;
}

const latest = (i: Incident) =>
    i.incident_updates
        ?.slice()
        .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0];
const revision = (i: Incident) => [i.id, i.status, latest(i)?.id ?? i.updated_at].join(':');

export default defineSignal({
    name: 'statuspage',
    summary: 'new outages, progress updates and recoveries on a public Statuspage',
    settings: {
        url: field.text(
            'The public status page, like githubstatus.com. It must support the Statuspage API.',
        ),
        minutes: field.optional(field.number('Minutes between checks. Defaults to 5, at least 1.')),
    },
    validate({ url }) {
        pageOrigin(url.trim());
    },
    async *watch(s, kit) {
        let origin = pageOrigin(s.url.trim());
        let previous = await kit.memo.get('incidents');
        while (!kit.signal.aborted) {
            const signal = AbortSignal.any([kit.signal, AbortSignal.timeout(15_000)]);
            const request = () =>
                fetch(origin + '/api/v2/incidents.json', { signal, redirect: 'manual' });
            let reply = await request();
            if ([301, 302, 307, 308].includes(reply.status)) {
                const site = canonicalOrigin(origin, reply.headers.get('location'));
                await reply.body?.cancel();
                if (!site) throw new Error('Enter the final address of the public status page.');
                origin = site;
                reply = await request();
            }
            const host = new URL(origin).host;
            if (!reply.ok) {
                await reply.body?.cancel();
                throw new Error(
                    host + ' returned ' + reply.status + '. Check the public Statuspage address.',
                );
            }
            const result = (await reply.json().catch(() => null)) as {
                incidents?: Incident[];
            } | null;
            if (!Array.isArray(result?.incidents))
                throw new Error(
                    'This page does not support the Statuspage API. Try watching its web page instead.',
                );
            const incidents = result.incidents
                .filter((i) => i?.id && i.name && i.status)
                .slice(0, 50);
            const seen = new Set<string>(previous ? JSON.parse(previous) : []);
            for (const item of incidents.slice().reverse()) {
                const key = revision(item);
                if (previous && !seen.has(key)) {
                    const update = latest(item)?.body?.slice(0, 3000) ?? '';
                    const url = origin + '/incidents/' + encodeURIComponent(item.id);
                    yield {
                        key,
                        text: host + ' · ' + item.name + ' (' + item.status + '). ' + update,
                        details: {
                            id: item.id,
                            title: item.name,
                            status: item.status,
                            impact: item.impact,
                            update,
                            url,
                        },
                    };
                }
            }
            const saved = JSON.stringify(
                [...new Set([...incidents.map(revision), ...seen])].slice(0, 200),
            );
            if (previous !== saved && !kit.signal.aborted) await kit.memo.set('incidents', saved);
            previous = saved;
            kit.status('Watching incidents on ' + host);
            await kit.sleep(Math.max(1, s.minutes ?? 5) * 60_000);
        }
    },
});
