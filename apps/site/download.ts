/**
 * `/download/<platform>`: the desktop app's latest release, served from sedge.sh. The asset's name
 * carries the version, so the address that stays the same is this one. The latest release comes
 * from GitHub's API (cached for five minutes, with a token when the Worker has one); the file
 * streams through the Worker as an attachment, ranges included, without being buffered. A release
 * whose desktop builds aren't attached yet gets a page that says so, never GitHub's.
 */

/** The platforms, the asset each serves, and how people call them. */
export const PLATFORMS: Readonly<Record<string, { name: string; asset: RegExp }>> = {
    macos: { name: 'macOS', asset: /^sedge-desktop-[^-]+-macos-universal\.dmg$/ },
    linux: { name: 'Linux', asset: /^sedge-desktop-[^-]+-linux-x64\.tar\.gz$/ },
    windows: { name: 'Windows', asset: /^sedge-desktop-[^-]+-windows-x64-setup\.exe$/ },
    'windows-portable': {
        name: 'Windows (portable)',
        asset: /^sedge-desktop-[^-]+-windows-x64\.zip$/,
    },
};

export const LATEST = 'https://api.github.com/repos/sedge-hq/sedge/releases/latest';

type Release = {
    tag_name?: string;
    assets?: ReadonlyArray<{ name: string; browser_download_url: string; size?: number }>;
};

/** What the latest release has for `platform`: its asset, or why there's none. */
export async function lookUp(
    platform: string,
    fetchLatest: () => Promise<Response>,
): Promise<
    | { asset: { name: string; url: string }; version: string }
    | { missing: 'platform' }
    | { missing: 'asset'; version: string }
    | { missing: 'release'; reason: string }
> {
    const wanted = PLATFORMS[platform];
    if (!wanted) return { missing: 'platform' };
    const response = await fetchLatest().catch((error: unknown) => String(error));
    if (typeof response === 'string') return { missing: 'release', reason: response };
    if (!response.ok) {
        const limited =
            response.status === 429 ||
            (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
        return {
            missing: 'release',
            reason: limited ? 'rate limited' : `GitHub answered ${response.status}`,
        };
    }
    const release = (await response.json()) as Release;
    const version = (release.tag_name ?? '').replace(/^v/, '');
    const asset = release.assets?.find((a) => wanted.asset.test(a.name));
    return asset
        ? { asset: { name: asset.name, url: asset.browser_download_url }, version }
        : { missing: 'asset', version };
}

/**
 * The asset, streamed through: the body goes straight on (a ~150 MB file is never held in
 * memory), the length and any range are passed through, and it's an attachment under its own
 * name. GitHub's download URL redirects to its file storage, which fetch follows.
 */
export async function stream(
    request: Request,
    asset: { name: string; url: string },
    fetchAsset: (url: string, init: RequestInit) => Promise<Response>,
): Promise<Response> {
    const range = request.headers.get('range');
    const upstream = await fetchAsset(asset.url, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: { 'user-agent': 'sedge.sh', ...(range ? { range } : {}) },
        redirect: 'follow',
    });
    if (!upstream.ok && upstream.status !== 206 && upstream.status !== 416)
        return new Response(`Couldn't fetch ${asset.name} (${upstream.status}).\n`, {
            status: 502,
        });
    const headers = new Headers({
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename="${asset.name}"`,
        // The address serves whatever is latest: browsers may keep it a few minutes.
        'cache-control': 'public, max-age=300',
        'accept-ranges': 'bytes',
    });
    for (const name of ['content-length', 'content-range', 'etag', 'last-modified']) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page for a build that isn't there yet, or a lookup that failed, in the site's look. */
export function notReady(platform: string, what: { version?: string; reason?: string }): Response {
    const name = PLATFORMS[platform]?.name ?? platform;
    const line = what.version
        ? `The ${name} build for ${what.version} isn't ready yet. It's usually there a few minutes after a release.`
        : `The latest release couldn't be looked up just now${what.reason === 'rate limited' ? ' (too many lookups for a moment)' : ''}. Try again in a minute.`;
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not ready yet · sedge</title>
<style>
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1f2328; --muted: #59636e; --card: #f6f8fa; --border: #d1d9e0; --accent: #1a7f37; }
@media (prefers-color-scheme: dark) { :root { --bg: #0d1117; --fg: #e6edf3; --muted: #9198a1; --card: #151b23; --border: #3d444d; --accent: #3fb950; } }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 36rem; margin: 0 auto; padding: 6rem 1rem; }
h1 { font-size: 1.5rem; line-height: 1.25; margin: 0 0 .75rem; }
p { color: var(--muted); margin: 0 0 1.5rem; }
a.button { display: inline-block; border: 1px solid var(--border); background: var(--card); color: var(--fg); border-radius: .75rem; padding: .6rem 1rem; text-decoration: none; font-weight: 500; margin-right: .75rem; }
a.button:hover { border-color: var(--muted); }
a { color: var(--accent); }
.mark { color: var(--accent); font-family: ui-monospace, monospace; font-weight: 700; letter-spacing: .05em; }
</style>
</head>
<body>
<main>
<p class="mark">sedge</p>
<h1>Not ready yet</h1>
<p>${escape(line)}</p>
<a class="button" href="/download/${escape(platform)}">Try again</a>
<a href="/docs/desktop">How to install the desktop app</a>
</main>
</body>
</html>
`;
    return new Response(html, {
        status: 503,
        headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'retry-after': '300',
        },
    });
}

/** The route: the file when it's there, the not-ready page when it isn't. */
export async function download(
    request: Request,
    platform: string,
    deps: {
        fetchLatest: () => Promise<Response>;
        fetchAsset: (url: string, init: RequestInit) => Promise<Response>;
    },
): Promise<Response | null> {
    const found = await lookUp(platform, deps.fetchLatest);
    if ('asset' in found) return stream(request, found.asset, deps.fetchAsset);
    if (found.missing === 'platform') return null;
    return notReady(
        platform,
        found.missing === 'asset' ? { version: found.version } : { reason: found.reason },
    );
}
