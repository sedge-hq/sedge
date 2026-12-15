'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

type Os = 'macos' | 'linux' | 'windows';

const PLATFORMS: ReadonlyArray<{ os: Os; name: string }> = [
    { os: 'macos', name: 'macOS' },
    { os: 'linux', name: 'Linux' },
    { os: 'windows', name: 'Windows' },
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

const LINK =
    'underline decoration-fd-border underline-offset-4 hover:text-fd-foreground hover:decoration-fd-foreground';

/**
 * The desktop app's downloads: the visitor's platform on the button, the others under it. Each goes
 * to `/download/<os>`, which the site's worker answers with the latest release's file.
 */
export function DesktopDownload() {
    const [os, setOs] = useState<Os | null>(null);
    useEffect(() => setOs(detect()), []);
    const mine = PLATFORMS.find((p) => p.os === os);
    const others = PLATFORMS.filter((p) => p.os !== os);
    return (
        <div>
            {mine ? (
                <a
                    href={`/download/${mine.os}`}
                    className="mx-auto flex h-13 w-fit items-center rounded-xl bg-fd-primary px-5 text-[15px] font-medium text-fd-primary-foreground hover:bg-fd-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
                >
                    Download for {mine.name}
                </a>
            ) : (
                <Link
                    href="/docs/desktop"
                    className="mx-auto flex h-13 w-fit items-center rounded-xl bg-fd-primary px-5 text-[15px] font-medium text-fd-primary-foreground hover:bg-fd-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
                >
                    Get the desktop app
                </Link>
            )}
            <p className="mt-3 text-sm text-fd-muted-foreground">
                {mine ? 'Also for ' : 'For '}
                {others.map((p, i) => (
                    <span key={p.os}>
                        {i === 0 ? '' : i === others.length - 1 ? ' and ' : ', '}
                        <a href={`/download/${p.os}`} className={LINK}>
                            {p.name}
                        </a>
                    </span>
                ))}
                .{' '}
                <Link href="/docs/desktop" className={LINK}>
                    Install guide
                </Link>
            </p>
        </div>
    );
}
