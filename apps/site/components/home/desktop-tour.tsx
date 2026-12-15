'use client';

import Link from 'next/link';
import { screens, type Previews } from '@/lib/previews';
import { Glyph } from './glyph';
import { Screenshot } from './screenshot';
import { useTabs } from './use-tabs';

export function DesktopTour({ previews }: { previews: Previews }) {
    const { selected, onKeyDown, tab, panel } = useTabs(screens.length);
    return (
        <section aria-label="Explore the desktop app">
            <div
                role="tablist"
                aria-label="Desktop features"
                onKeyDown={onKeyDown}
                className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-2xl border border-fd-border/70 bg-fd-muted p-1 text-[13px] sm:flex sm:w-fit sm:max-w-none sm:justify-center sm:text-sm"
            >
                {screens.map((screen, i) => (
                    <button
                        key={screen.name}
                        {...tab(i)}
                        className="group flex cursor-pointer items-center justify-center gap-2 rounded-xl py-2.5 font-medium text-fd-muted-foreground hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring aria-selected:bg-fd-background aria-selected:text-fd-foreground aria-selected:shadow-sm aria-selected:ring-1 aria-selected:ring-black/5 sm:px-2.5 lg:px-4 dark:aria-selected:bg-fd-border/80 dark:aria-selected:ring-white/5"
                    >
                        <Glyph
                            name={screen.icon}
                            className="hidden group-aria-selected:text-fd-primary md:block"
                        />
                        {screen.name}
                    </button>
                ))}
            </div>
            {screens.map((screen, i) => (
                <div key={screen.name} {...panel(i)} hidden={i !== selected}>
                    {i === selected && (
                        <figure>
                            <figcaption className="my-3 grid min-h-10 place-items-center text-center text-sm text-balance sm:my-4 sm:min-h-6">
                                <Link
                                    href={screen.href}
                                    className="group text-fd-muted-foreground hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-fd-ring"
                                >
                                    {screen.text}
                                    <span className="whitespace-nowrap">
                                        &nbsp;
                                        <Glyph
                                            name="arrowRight"
                                            className="inline -translate-y-px text-fd-primary motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                                        />
                                    </span>
                                </Link>
                            </figcaption>
                            <Screenshot tour image={previews[screen.id]} alt={screen.alt} />
                        </figure>
                    )}
                </div>
            ))}
        </section>
    );
}
