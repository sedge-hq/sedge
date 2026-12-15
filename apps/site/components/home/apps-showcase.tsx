'use client';
import Link from 'next/link';
import { examples, type Previews } from '@/lib/previews';
import { useCopy } from '../copy-command';
import { Glyph } from './glyph';
import { Screenshot } from './screenshot';
import { useTabs } from './use-tabs';

function Prompt({ text }: { text: string }) {
    const { state, copy } = useCopy(text);
    return (
        <figcaption className="mt-5 flex flex-col items-start gap-3 text-sm leading-relaxed sm:flex-row sm:gap-6">
            <p className="flex-1 text-pretty text-fd-muted-foreground select-text">{text}</p>
            <button
                type="button"
                onClick={() => void copy()}
                className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border bg-fd-card px-3 font-medium hover:border-fd-muted-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
                aria-live="polite"
            >
                <Glyph
                    name={state === 'copied' ? 'check' : 'copy'}
                    className={state === 'copied' ? 'text-fd-primary' : ''}
                />
                {state === 'copied'
                    ? 'Copied'
                    : state === 'failed'
                      ? 'Select the text to copy'
                      : 'Copy prompt'}
            </button>
        </figcaption>
    );
}

export function AppsShowcase({ previews }: { previews: Previews }) {
    const { selected, select, tab, panel, onKeyDown } = useTabs(examples.length);
    return (
        <div className="grid items-start gap-4 md:grid-cols-[13.5rem_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-6">
            <div className="hidden md:block">
                <div
                    role="tablist"
                    aria-label="App examples"
                    aria-orientation="vertical"
                    onKeyDown={onKeyDown}
                    className="grid gap-1"
                >
                    {examples.map((app, i) => (
                        <button
                            key={app.id}
                            {...tab(i)}
                            className="flex cursor-pointer items-center gap-3 rounded-xl p-2 text-left text-sm font-medium text-fd-muted-foreground hover:bg-fd-muted hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring aria-selected:bg-fd-accent aria-selected:text-fd-primary lg:py-2.5"
                        >
                            <img
                                src={previews[app.id].thumbnail}
                                loading="lazy"
                                decoding="async"
                                alt=""
                                width={128}
                                height={78}
                                className="h-auto w-14 shrink-0 rounded-md bg-fd-muted outline-1 -outline-offset-1 outline-black/10 lg:w-16 dark:outline-white/10"
                            />
                            {app.title}
                        </button>
                    ))}
                </div>
            </div>
            <div className="flex items-center justify-between gap-2 md:hidden">
                <label className="relative flex min-w-0 items-center">
                    <select
                        value={selected}
                        onChange={(e) => select(Number(e.target.value))}
                        aria-label="Choose an app example"
                        className="h-11 w-full cursor-pointer appearance-none rounded-lg border bg-fd-card pr-9 pl-3 font-medium focus-visible:outline-2 focus-visible:outline-fd-ring"
                    >
                        {examples.map((app, i) => (
                            <option key={app.id} value={i}>
                                {app.title}
                            </option>
                        ))}
                    </select>
                    <Glyph name="chevronDown" className="pointer-events-none absolute right-3" />
                </label>
                <div className="flex shrink-0 items-center gap-1 text-sm">
                    <span className="mr-1 text-fd-muted-foreground tabular-nums" aria-live="polite">
                        {selected + 1} / {examples.length}
                    </span>
                    {[-1, 1].map((step) => (
                        <button
                            type="button"
                            key={step}
                            onClick={() =>
                                select((selected + step + examples.length) % examples.length)
                            }
                            aria-label={step < 0 ? 'Previous app' : 'Next app'}
                            className="grid size-10 cursor-pointer place-items-center rounded-lg border hover:bg-fd-muted focus-visible:outline-2 focus-visible:outline-fd-ring"
                        >
                            <Glyph name="chevronRight" className={step < 0 ? 'rotate-180' : ''} />
                        </button>
                    ))}
                </div>
            </div>
            <div className="min-w-0 md:col-start-2 md:row-span-2 md:row-start-1">
                {examples.map((app, i) => (
                    <div key={app.id} {...panel(i)} hidden={i !== selected}>
                        {i === selected && (
                            <figure>
                                <Screenshot image={previews[app.id]} alt={app.alt} />
                                <Prompt text={app.ask} />
                            </figure>
                        )}
                    </div>
                ))}
            </div>
            <Link
                href="/docs/app-gallery"
                className="inline-flex items-center gap-1.5 justify-self-start text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-fd-ring md:col-start-1 md:ml-2"
            >
                See all examples <Glyph name="arrowRight" className="text-fd-primary" />
            </Link>
        </div>
    );
}
