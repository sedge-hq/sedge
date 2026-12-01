'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

type Os = 'macos' | 'linux' | 'windows';

const PLATFORMS: ReadonlyArray<{ os: Os; name: string; file: string }> = [
    { os: 'macos', name: 'macOS', file: '.dmg, Apple silicon and Intel' },
    { os: 'linux', name: 'Linux', file: '.tar.gz, x64' },
    { os: 'windows', name: 'Windows', file: 'installer, x64' },
];

/** The visitor's platform, from what the browser says (null when it doesn't match one). */
const detect = (): Os | null => {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = `${nav.userAgentData?.platform ?? ''} ${navigator.userAgent}`.toLowerCase();
    if (/iphone|ipad|android/.test(platform)) return null;
    if (/mac/.test(platform)) return 'macos';
    if (/win/.test(platform)) return 'windows';
    if (/linux|x11/.test(platform)) return 'linux';
    return null;
};

/**
 * The desktop app's downloads: the visitor's platform first, the others beside it. Each goes to
 * `/download/<os>`, which the site's worker sends to the latest release's file.
 */
export function DesktopDownload() {
    const [os, setOs] = useState<Os | null>(null);
    useEffect(() => setOs(detect()), []);
    const mine = PLATFORMS.find((p) => p.os === os);
    const others = PLATFORMS.filter((p) => p.os !== os);
    return (
        <section aria-labelledby="desktop" className="mb-10">
            <h2 id="desktop" className="mb-1 font-semibold">
                The desktop app{' '}
                <span className="font-normal text-fd-muted-foreground">(experimental)</span>
            </h2>
            <p className="mb-4 text-fd-muted-foreground text-pretty">
                A window on the same sedge: chats, projects, approvals, notifications and settings,
                for macOS, Linux and Windows.
            </p>
            <div className="flex flex-wrap items-center gap-3">
                {mine ? (
                    <a
                        href={`/download/${mine.os}`}
                        className="rounded-xl border bg-fd-card px-4 py-2.5 font-medium hover:border-fd-muted-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
                    >
                        Download for {mine.name}
                        <span className="ml-2 text-sm font-normal text-fd-muted-foreground">
                            {mine.file}
                        </span>
                    </a>
                ) : null}
                {mine?.os === 'windows' ? (
                    <a
                        href="/download/windows-portable"
                        className="text-sm text-fd-muted-foreground underline underline-offset-2"
                    >
                        portable .zip
                    </a>
                ) : null}
                <span className="text-sm text-fd-muted-foreground">
                    {mine ? 'Also for ' : 'For '}
                    {others.map((p, i) => (
                        <span key={p.os}>
                            {i > 0 ? (i === others.length - 1 ? ' and ' : ', ') : ''}
                            <a
                                href={`/download/${p.os}`}
                                className="text-fd-foreground underline underline-offset-2"
                            >
                                {p.name}
                            </a>
                            {p.os === 'windows' ? (
                                <>
                                    {' ('}
                                    <a
                                        href="/download/windows-portable"
                                        className="underline underline-offset-2"
                                    >
                                        portable .zip
                                    </a>
                                    {')'}
                                </>
                            ) : null}
                        </span>
                    ))}
                    .{' '}
                    <Link
                        href="/docs/desktop"
                        className="text-fd-foreground underline underline-offset-2"
                    >
                        How to install it
                    </Link>
                </span>
            </div>
        </section>
    );
}
