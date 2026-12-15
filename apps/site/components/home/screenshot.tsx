'use client';

import { useEffect, useRef, useState } from 'react';
import type { Preview } from '@/lib/previews';
import { Logo } from '../logo';

// Match the homepage's 64rem container and the 15rem gallery rail (including the gap).
const full =
    '(min-width: 1072px) 1024px, (min-width: 640px) calc(100vw - 48px), calc(100vw - 32px)';
const example = '(min-width: 1072px) 784px, (min-width: 768px) calc(100vw - 288px), ' + full;

/** Each tab owns its image state. The low-resolution preview is part of the static HTML.
 * An old request finishing late can never replace the active image or hide its loader. */
export function Screenshot({
    image,
    alt,
    tour = false,
}: {
    image: Preview;
    alt: string;
    tour?: boolean;
}) {
    const ref = useRef<HTMLImageElement>(null);
    const [original, setOriginal] = useState(false);
    const [state, setState] = useState<'initial' | 'loading' | 'ready' | 'failed'>('initial');
    // A cached image can finish (or fail) before React attaches its handlers.
    useEffect(() => {
        const img = ref.current;
        if (!img) return;
        if (!img.complete) setState('loading');
        else if (img.naturalWidth) setState('ready');
        else if (!original) setOriginal(true);
        else setState('failed');
    }, [original]);
    return (
        <a
            href={image.src}
            target="_blank"
            rel="noopener"
            className="relative block cursor-zoom-in overflow-hidden rounded-xl bg-[#161618] bg-cover shadow-[0_16px_36px_-18px_rgba(0,0,0,0.38)] outline-1 -outline-offset-1 outline-black/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-fd-ring dark:outline-white/10"
            style={{
                backgroundImage: `url("${image.placeholder}")`,
                aspectRatio: `${image.width}/${image.height}`,
            }}
            aria-busy={state === 'loading'}
            aria-label={`Open full-size screenshot in a new tab. ${alt}`}
        >
            {state === 'failed' ? (
                <span className="absolute inset-0 grid place-items-center bg-black/50 text-sm text-white underline underline-offset-4">
                    Open the original screenshot
                </span>
            ) : (
                <picture key={original ? 'png' : 'webp'}>
                    {!original && (
                        <source
                            type="image/webp"
                            srcSet={image.srcSet}
                            sizes={tour ? full : example}
                        />
                    )}
                    <img
                        ref={ref}
                        src={image.src}
                        alt={alt}
                        width={image.width}
                        height={image.height}
                        className="block h-auto w-full text-transparent"
                        loading={tour ? 'eager' : 'lazy'}
                        fetchPriority={tour ? 'high' : 'auto'}
                        decoding="async"
                        onLoad={() => setState('ready')}
                        onError={() => (original ? setState('failed') : setOriginal(true))}
                    />
                </picture>
            )}
            {state === 'loading' && (
                <span
                    className="screenshot-loading pointer-events-none absolute inset-0 grid place-items-center"
                    role="status"
                >
                    <span className="inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-[#121416]/90 px-4 py-2 text-sm text-white shadow-md">
                        <Logo className="h-4 text-[#53c967]" />
                        Loading preview…
                    </span>
                </span>
            )}
        </a>
    );
}
