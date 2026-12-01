import { describe, expect, it } from 'vitest';
import { download } from './download';

const release = {
    tag_name: 'v0.18.0',
    assets: [
        {
            name: 'sedge-desktop-0.18.0-macos-universal.dmg',
            browser_download_url: 'https://gh/mac.dmg',
        },
        {
            name: 'sedge-desktop-0.18.0-macos-universal.dmg.sha256',
            browser_download_url: 'https://gh/mac.sha',
        },
        {
            name: 'sedge-desktop-0.18.0-linux-x64.tar.gz',
            browser_download_url: 'https://gh/linux.tgz',
        },
        {
            name: 'sedge-desktop-0.18.0-windows-x64-setup.exe',
            browser_download_url: 'https://gh/setup.exe',
        },
        {
            name: 'sedge-desktop-0.18.0-windows-x64.zip',
            browser_download_url: 'https://gh/win.zip',
        },
    ],
};
const latest = (body: unknown, init?: ResponseInit) => () =>
    Promise.resolve(new Response(JSON.stringify(body), init));

/** A file of `size` bytes, answering ranges as GitHub's storage does. */
const files = (size: number) => {
    const asked: Array<{ url: string; range: string | null }> = [];
    const fetchAsset = (url: string, init: RequestInit) => {
        const range = new Headers(init.headers).get('range');
        asked.push({ url, range });
        const m = range ? /bytes=(\d+)-(\d*)/.exec(range) : null;
        if (m && Number(m[1]) >= size)
            return Promise.resolve(
                new Response(null, {
                    status: 416,
                    headers: { 'content-range': `bytes */${size}` },
                }),
            );
        const from = m ? Number(m[1]) : 0;
        const to = m && m[2] ? Number(m[2]) : size - 1;
        return Promise.resolve(
            new Response(new Uint8Array(to - from + 1), {
                status: m ? 206 : 200,
                headers: {
                    'content-length': String(to - from + 1),
                    ...(m ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}),
                },
            }),
        );
    };
    return { asked, fetchAsset };
};

describe('/download/<platform>', () => {
    it('serves the latest release’s file from sedge.sh, as an attachment under its own name', async () => {
        const { asked, fetchAsset } = files(1000);
        const response = (await download(new Request('https://sedge.sh/download/macos'), 'macos', {
            fetchLatest: latest(release),
            fetchAsset,
        }))!;
        expect(response.status).toBe(200);
        expect(asked[0]!.url).toBe('https://gh/mac.dmg');
        expect(response.headers.get('content-disposition')).toBe(
            'attachment; filename="sedge-desktop-0.18.0-macos-universal.dmg"',
        );
        expect(response.headers.get('content-length')).toBe('1000');
        expect((await response.arrayBuffer()).byteLength).toBe(1000);
    });

    it('gives Windows the installer, and the zip as the portable download', async () => {
        const one = files(10);
        await download(new Request('https://sedge.sh/download/windows'), 'windows', {
            fetchLatest: latest(release),
            fetchAsset: one.fetchAsset,
        });
        const two = files(10);
        await download(
            new Request('https://sedge.sh/download/windows-portable'),
            'windows-portable',
            {
                fetchLatest: latest(release),
                fetchAsset: two.fetchAsset,
            },
        );
        expect(one.asked[0]!.url).toBe('https://gh/setup.exe');
        expect(two.asked[0]!.url).toBe('https://gh/win.zip');
    });

    it('resumes a download with a range, and fails a range past the end cleanly', async () => {
        const { fetchAsset } = files(1000);
        const resumed = (await download(
            new Request('https://sedge.sh/download/linux', { headers: { range: 'bytes=600-' } }),
            'linux',
            { fetchLatest: latest(release), fetchAsset },
        ))!;
        expect(resumed.status).toBe(206);
        expect(resumed.headers.get('content-range')).toBe('bytes 600-999/1000');
        expect((await resumed.arrayBuffer()).byteLength).toBe(400);
        const past = (await download(
            new Request('https://sedge.sh/download/linux', { headers: { range: 'bytes=5000-' } }),
            'linux',
            { fetchLatest: latest(release), fetchAsset },
        ))!;
        expect(past.status).toBe(416);
    });

    it('says the build isn’t ready yet, on sedge.sh, when the release doesn’t have it', async () => {
        const { asked, fetchAsset } = files(10);
        const response = (await download(new Request('https://sedge.sh/download/macos'), 'macos', {
            fetchLatest: latest({ tag_name: 'v0.17.3', assets: [] }),
            fetchAsset,
        }))!;
        expect(response.status).toBe(503);
        expect(response.headers.get('content-type')).toContain('text/html');
        const page = await response.text();
        expect(page).toContain("The macOS build for 0.17.3 isn't ready yet");
        expect(page).toContain('href="/download/macos"');
        expect(page).not.toContain('github.com');
        expect(asked).toHaveLength(0);
    });

    it('says to try again, without sending anyone to GitHub, when the lookup is rate limited', async () => {
        const response = (await download(new Request('https://sedge.sh/download/linux'), 'linux', {
            fetchLatest: latest(
                { message: 'API rate limit exceeded' },
                {
                    status: 403,
                    headers: { 'x-ratelimit-remaining': '0' },
                },
            ),
            fetchAsset: files(10).fetchAsset,
        }))!;
        expect(response.status).toBe(503);
        expect(await response.text()).toContain('too many lookups');
    });

    it('leaves addresses that aren’t a platform to the rest of the site', async () => {
        expect(
            await download(new Request('https://sedge.sh/download/beos'), 'beos', {
                fetchLatest: latest(release),
                fetchAsset: files(10).fetchAsset,
            }),
        ).toBeNull();
    });
});
