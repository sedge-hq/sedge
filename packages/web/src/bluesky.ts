import { defineSignal, field, type Kit, type Settings } from '@sedge-hq/kit';
import { publications } from './publications';

const settings = {
    profile: field.text('Paste a public Bluesky profile link or handle, like @bsky.app.'),
    contains: field.optional(
        field.text(
            'Only alert for posts containing these words in order. This filter runs on your computer.',
        ),
    ),
};
interface Entry {
    reason?: unknown;
    reply?: unknown;
    post?: {
        uri: string;
        author: { did: string; handle: string };
        record: { text: string; reply?: unknown; createdAt?: string };
    };
}
export function profileName(value: string) {
    const input = value.trim();
    const link = URL.canParse(input) ? new URL(input) : undefined;
    const name = (
        link
            ? (link.origin === 'https://bsky.app' &&
                  !link.username &&
                  !link.password &&
                  link.pathname.match(/^\/profile\/([^/]+)\/?$/)?.[1]) ||
              ''
            : input.replace(/^@/, '')
    ).toLowerCase();
    const label = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;
    if (
        name.length > 253 ||
        !/\.[a-z][a-z\d-]*$/.test(name) ||
        !name.split('.').every((part) => label.test(part))
    ) {
        if (link && /^did:plc:[a-z2-7]{24}$/.test(name)) return name;
        throw new Error(
            'Paste a public profile link from bsky.app or a full handle like @bsky.app.',
        );
    }
    return name;
}

type Get = (url: string, init: RequestInit) => Promise<Response>;
export async function* bluesky(s: Settings<typeof settings>, kit: Kit, get: Get = fetch) {
    const name = profileName(s.profile);
    const filter = s.contains?.trim().toLowerCase();
    const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed');
    url.searchParams.set('actor', name);
    url.searchParams.set('filter', 'posts_no_replies');
    url.searchParams.set('limit', '100');
    while (!kit.signal.aborted) {
        const response = await get(url.href, {
            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(20_000)]),
            redirect: 'error',
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(
                'Bluesky returned ' + response.status + '. Check that this profile is public.',
            );
        }
        const data = (await response.json()) as { feed?: Entry[] };
        if (!Array.isArray(data?.feed)) throw new Error('Bluesky did not return a list of posts.');
        const posts = data.feed.flatMap(({ post, reason, reply }) => {
            if (
                !post ||
                reason ||
                reply ||
                post.record?.reply ||
                typeof post.record?.text !== 'string'
            )
                return [];
            const { handle, did } = post.author;
            if (name !== did && name !== handle.toLowerCase()) return [];
            const id = post.uri.split('/').at(-1);
            if (!id || (filter && !post.record.text.toLowerCase().includes(filter))) return [];
            const link =
                'https://bsky.app/profile/' +
                encodeURIComponent(handle) +
                '/post/' +
                encodeURIComponent(id);
            const text = post.record.text.trim().slice(0, 4096);
            return [
                {
                    key: post.uri,
                    text: '@' + handle + ' on Bluesky: ' + (text || 'New post') + ' ' + link,
                    details: { handle, text, url: link, at: post.record.createdAt },
                },
            ];
        });
        yield* publications(kit, posts);
        kit.status(
            'Watching ' +
                (name.startsWith('did:') ? 'a Bluesky profile' : '@' + name + ' on Bluesky'),
        );
        await kit.sleep(5 * 60_000);
    }
}

export default defineSignal({
    name: 'bluesky',
    summary: 'new original posts from a public Bluesky profile, optionally matching a phrase',
    settings,
    validate({ profile }) {
        profileName(profile);
    },
    watch: bluesky,
});
