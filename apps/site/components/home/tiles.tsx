'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal, useTimeline } from './timeline';

/* Each tile does one small thing, once, when it comes into view. */

function Tile({
    title,
    text,
    href,
    link,
    wide,
    children,
}: {
    title: string;
    text: string;
    href: string;
    link: string;
    wide?: boolean;
    children: ReactNode;
}) {
    return (
        <li
            className={`flex flex-col overflow-hidden rounded-2xl border bg-fd-card ${wide ? 'sm:col-span-2' : ''}`}
        >
            <div className="p-5 pb-4 sm:p-6 sm:pb-4">
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 text-fd-muted-foreground text-pretty">
                    {text}{' '}
                    <Link
                        href={href}
                        className="whitespace-nowrap text-fd-foreground underline decoration-fd-border underline-offset-4 hover:decoration-fd-foreground"
                    >
                        {link}
                    </Link>
                </p>
            </div>
            <div className="mt-auto" aria-hidden="true">
                {children}
            </div>
        </li>
    );
}

const MOTION = [
    ['13:21', 'animal'],
    ['13:40', 'nothing'],
    ['13:47', 'animal'],
    ['14:02', 'person'],
] as const;
const QUIET_AT = [500, 1200, 1900, 2600, 3300, 4000, 4700, 5400, 6300];

/** docs/use-cases.md, "Who's at the door": a cheap model labels each event; only some wake it. */
function Quiet() {
    const { ref, step } = useTimeline(QUIET_AT);
    return (
        <div
            ref={ref}
            className="grid gap-x-8 gap-y-4 px-5 pb-6 sm:grid-cols-2 sm:items-end sm:px-6"
        >
            <ul className="hd-events">
                {MOTION.map(([time, label], i) => {
                    const arrived = step > i * 2;
                    const labelled = step > i * 2 + 1;
                    const wakes = label === 'person';
                    return (
                        <li
                            key={time}
                            data-show={arrived || undefined}
                            data-dropped={(labelled && !wakes) || undefined}
                            data-wakes={(labelled && wakes) || undefined}
                        >
                            <time>{time}</time> motion
                            <span data-show={labelled || undefined}>{label}</span>
                        </li>
                    );
                })}
            </ul>
            <p className="hd-bubble" data-show={step >= QUIET_AT.length || undefined}>
                Someone's at the front door (labelled person, 14:02)
            </p>
        </div>
    );
}

const BUDGET_AT = [400];

function Budget() {
    const { ref, step } = useTimeline(BUDGET_AT);
    return (
        <div ref={ref} className="px-5 pb-6 sm:px-6">
            <p className="text-[40px] leading-none font-semibold tracking-tight tabular-nums">
                $0.22
                <span className="ml-2 text-base font-normal tracking-normal text-fd-muted-foreground">
                    of $5.00 today
                </span>
            </p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-fd-border">
                <div
                    className="h-full origin-left rounded-full bg-fd-primary transition-transform duration-1000 ease-out"
                    style={{ transform: `scaleX(${step ? 0.044 : 0})` }}
                />
            </div>
        </div>
    );
}

const RESUME_AT = [400, 800, 1200, 2000, 3200, 3600, 4000];
const RESTART = 4;

function Resume() {
    const { ref, step } = useTimeline(RESUME_AT);
    const finished = step <= RESTART ? Math.min(step, 3) : step - 1;
    return (
        <div ref={ref} className="px-5 pb-6 sm:px-6">
            <div className="flex items-center gap-1.5">
                {Array.from({ length: 6 }, (_, i) => (
                    <span key={i} className="contents">
                        {i === 3 ? (
                            <span className="hd-restart" data-show={step >= RESTART || undefined} />
                        ) : null}
                        <span className="hd-step" data-done={i < finished || undefined} />
                    </span>
                ))}
            </div>
            <p className="mt-3 h-5 font-mono text-[13px] text-fd-muted-foreground">
                {step < RESTART
                    ? `step ${Math.max(finished, 1)} of 6`
                    : step === RESTART
                      ? 'restarting'
                      : step < RESUME_AT.length
                        ? 'carries on from step 4'
                        : 'done'}
            </p>
        </div>
    );
}

const MEMORY_AT = [900];

function Memory() {
    const { ref, step } = useTimeline(MEMORY_AT);
    return (
        <div ref={ref} className="px-5 pb-6 font-mono text-[13px] leading-6 sm:px-6">
            <p className="text-fd-muted-foreground">~/.sedge/memory/MEMORY.md</p>
            <p>- Short answers first</p>
            <Reveal show={step > 0}>
                <p className="hd-written">- Deploys go out on Fridays</p>
            </Reveal>
        </div>
    );
}

const SANDBOX_AT = [1000];

function Sandbox() {
    const { ref, step } = useTimeline(SANDBOX_AT);
    return (
        <div ref={ref} className="px-5 pb-6 font-mono text-[13px] leading-6 sm:px-6">
            <p>
                <span className="text-fd-muted-foreground select-none">$ </span>cat
                ~/.ssh/id_ed25519
            </p>
            <p
                className="text-[#cf222e] transition-opacity duration-300 dark:text-[#f85149]"
                style={{ opacity: step }}
            >
                Operation not permitted
            </p>
        </div>
    );
}

export function Tiles() {
    return (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Tile
                wide
                title="It stays quiet"
                text="Filters drop what doesn't matter for free, and a cheap model can read the rest first. You hear about the person at the door, not the cat."
                href="/docs/channels-and-signals#filtering-throttling-and-triage"
                link="Filters and triage"
            >
                <Quiet />
            </Tile>
            <Tile
                title="It keeps to a budget"
                text="Cap the runs, tokens or dollars. At the limit, automated work waits and you still get answers."
                href="/docs/limits"
                link="Limits"
            >
                <Budget />
            </Tile>
            <Tile
                title="Restarts don't lose work"
                text="A run that a restart cuts short picks up where it stopped."
                href="/docs/how-it-works"
                link="How it works"
            >
                <Resume />
            </Tile>
            <Tile
                title="It remembers"
                text="Plain files it keeps itself and checks every night. Read or edit them whenever you like."
                href="/docs/memory"
                link="Memory"
            >
                <Memory />
            </Tile>
            <Tile
                title="It can't reach your keys"
                text="Turn on the sandbox (macOS and Linux) and its commands can't read your SSH keys or cloud logins."
                href="/docs/sandbox"
                link="Sandbox"
            >
                <Sandbox />
            </Tile>
        </ul>
    );
}
