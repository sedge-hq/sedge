import installer from '../../scripts/install.sh';

interface Env {
    readonly ASSETS: Fetcher;
    /** Set by `bun run preview`: wrangler dev hands the worker sedge.sh URLs over plain HTTP. */
    readonly DEV?: string;
}

/** Command-line clients get the installer at `/`; browsers get the page. */
const CLI = /^(curl|wget|fetch|httpie|xh|powershell|libfetch|aria2)\b/i;

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const local =
            Boolean(env.DEV) || url.hostname === 'localhost' || url.hostname === '127.0.0.1';
        // One canonical address: plain HTTP and www. both go to https://sedge.sh in one hop, the
        // installer included (`curl -fsSL sedge.sh` follows redirects with -L).
        if (!local && (url.protocol === 'http:' || url.hostname.startsWith('www.'))) {
            url.protocol = 'https:';
            url.hostname = url.hostname.replace(/^www\./, '');
            return Response.redirect(url.toString(), 301);
        }
        const response = await serve(request, url, env);
        const secured = new Response(response.body, response);
        secured.headers.set('strict-transport-security', 'max-age=31536000');
        return secured;
    },
} satisfies ExportedHandler<Env>;

/** The desktop app's asset for each platform in a release, by its name's end. */
export const DESKTOP: Readonly<Record<string, RegExp>> = {
    macos: /^sedge-desktop-[^-]+-macos-[^.]+\.dmg$/,
    linux: /^sedge-desktop-[^-]+-linux-x64\.tar\.gz$/,
    windows: /^sedge-desktop-[^-]+-windows-x64\.zip$/,
};

/**
 * The latest release's desktop asset for `os`: asset names carry the version, so the address
 * that stays the same is `/download/<os>`. The GitHub answer is cached for five minutes, so a
 * busy page doesn't spend the API's rate limit; without the asset (a release still building),
 * the releases page.
 */
export async function downloadUrl(os: string, fetchRelease: () => Promise<Response>) {
    const pattern = DESKTOP[os];
    if (!pattern) return null;
    const releases = 'https://github.com/sedge-hq/sedge/releases/latest';
    const response = await fetchRelease().catch(() => null);
    if (!response?.ok) return releases;
    const release = (await response.json()) as {
        assets?: ReadonlyArray<{ name: string; browser_download_url: string }>;
    };
    return release.assets?.find((a) => pattern.test(a.name))?.browser_download_url ?? releases;
}

async function serve(request: Request, url: URL, env: Env): Promise<Response> {
    const download = /^\/download\/(macos|linux|windows)\/?$/.exec(url.pathname);
    if (download) {
        const to = await downloadUrl(download[1]!, () =>
            fetch('https://api.github.com/repos/sedge-hq/sedge/releases/latest', {
                headers: { 'user-agent': 'sedge.sh', accept: 'application/vnd.github+json' },
                cf: { cacheTtl: 300, cacheEverything: true },
            }),
        );
        return new Response(null, {
            status: 302,
            headers: { location: to!, 'cache-control': 'public, max-age=300' },
        });
    }
    const wantsInstaller =
        url.pathname === '/install.sh' ||
        url.pathname === '/install' ||
        (url.pathname === '/' && CLI.test(request.headers.get('user-agent') ?? ''));
    if (wantsInstaller) {
        return new Response(installer, {
            headers: {
                'content-type': 'text/x-shellscript; charset=utf-8',
                'cache-control': 'public, max-age=300',
            },
        });
    }
    const response = await env.ASSETS.fetch(request);
    // The docs' search index is a JSON file without an extension.
    if (url.pathname === '/api/search') {
        const typed = new Response(response.body, response);
        typed.headers.set('content-type', 'application/json; charset=utf-8');
        return typed;
    }
    return response;
}
