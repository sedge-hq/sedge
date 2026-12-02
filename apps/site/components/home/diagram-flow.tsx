'use client';
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';
import { Playback, useTimeline } from './timeline';

/*
 * One event through the diagram: a signal, the inbox, a run that reads its memory and asks first,
 * the outbox, you, and your reply back in as an event. The boxes and lines are the diagram's own
 * (scripts/architecture.ts): move them there and move them here.
 */
const SIGNALS = [64, 208, 216, 50];
const INBOX = [64, 354, 216, 72];
const RUN = [344, 354, 502, 72];
const MEMORY = [344, 224, 150, 58];
const APPROVALS = [520, 484, 150, 58];
const OUTBOX = [906, 358, 138, 64];
const YOU = [1098, 344, 52, 56];

/** Each leg: where it goes, how long it takes (ms), and the box it lights when it gets there. */
const LEGS: ReadonlyArray<{
    points: ReadonlyArray<readonly [number, number]>;
    ms: number;
    to: ReadonlyArray<number>;
}> = [
    {
        points: [
            [64, 233],
            [44, 233],
            [44, 390],
            [60, 390],
        ],
        ms: 900,
        to: INBOX,
    },
    {
        points: [
            [284, 390],
            [338, 390],
        ],
        ms: 450,
        to: RUN,
    },
    {
        points: [
            [419, 346],
            [419, 290],
        ],
        ms: 450,
        to: MEMORY,
    },
    {
        points: [
            [595, 434],
            [595, 476],
        ],
        ms: 450,
        to: APPROVALS,
    },
    {
        points: [
            [595, 548],
            [595, 562],
            [975, 562],
            [975, 430],
        ],
        ms: 1100,
        to: OUTBOX,
    },
    {
        points: [
            [1050, 390],
            [1094, 390],
        ],
        ms: 450,
        to: YOU,
    },
    {
        points: [
            [1124, 464],
            [1124, 622],
            [44, 622],
            [44, 390],
            [60, 390],
        ],
        ms: 2200,
        to: INBOX,
    },
    {
        points: [
            [284, 390],
            [338, 390],
        ],
        ms: 450,
        to: RUN,
    },
    {
        points: [
            [852, 390],
            [900, 390],
        ],
        ms: 450,
        to: OUTBOX,
    },
    {
        points: [
            [1050, 390],
            [1094, 390],
        ],
        ms: 450,
        to: YOU,
    },
];
const PAUSE = 500;
/** The moving light's length, the same on every line. */
const LIGHT = 36;

function Light({
    points,
    ms,
    playing,
}: {
    points: (typeof LEGS)[number]['points'];
    ms: number;
    playing: boolean;
}) {
    const length = points.reduce(
        (sum, [x, y], i) =>
            i ? sum + Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1]) : 0,
        0,
    );
    return (
        <path
            d={`M${points.map((point) => point.join(' ')).join('L')}`}
            className="hd-light"
            style={
                {
                    strokeDasharray: `${LIGHT} ${length + LIGHT}`,
                    '--from': LIGHT,
                    '--to': -length,
                    animationDuration: `${ms}ms`,
                    animationPlayState: playing ? 'running' : 'paused',
                } as CSSProperties
            }
        />
    );
}

// The signal lights, then each leg leaves and, when it arrives, its box lights; then it goes quiet.
const AT: Array<number> = [600];
let clock = 600 + PAUSE;
for (const leg of LEGS) {
    AT.push(clock, clock + leg.ms);
    clock += leg.ms + PAUSE;
}
AT.push(clock + 600);

export function DiagramFlow({ children }: { children: ReactNode }) {
    const scene = useTimeline(AT);
    const { step } = scene;
    // Odd steps hold a lit box (0 is the signal's own), even ones have a leg under way.
    const leg = step >= 2 && step % 2 === 0 ? step / 2 - 1 : -1;
    const lit = scene.done ? undefined : step === 1 ? SIGNALS : LEGS[(step - 3) / 2]?.to;

    // On a small screen the diagram is wider than its box: keep what's next in view, until the
    // reader scrolls it themselves.
    const scroller = useRef<HTMLDivElement>(null);
    const following = useRef(true);
    useEffect(() => {
        const element = scroller.current;
        if (step === 0) following.current = true;
        const next = step < 2 ? SIGNALS : LEGS[leg]?.to;
        if (!element || !next || !following.current || scene.still) return;
        if (element.scrollWidth <= element.clientWidth) return;
        const scale = element.scrollWidth / 1200;
        element.scrollTo({
            left: (next[0]! + next[2]! / 2) * scale - element.clientWidth / 2,
            behavior: 'smooth',
        });
    }, [step, leg, scene.still]);
    const stopFollowing = () => {
        following.current = false;
    };

    return (
        <div ref={scene.ref} className="hd-diagram">
            {/* On a small screen it keeps a size you can read, and scrolls sideways. */}
            <div
                ref={scroller}
                onPointerDown={stopFollowing}
                onWheel={stopFollowing}
                onKeyDown={stopFollowing}
                role="region"
                aria-label="Diagram: how sedge works"
                tabIndex={0}
                className="overflow-x-auto rounded-2xl border focus-visible:outline-2 focus-visible:outline-fd-ring"
            >
                <div className="relative min-w-[880px] lg:min-w-0">
                    {children}
                    <svg
                        viewBox="0 0 1200 660"
                        className="pointer-events-none absolute inset-0 size-full"
                        aria-hidden="true"
                    >
                        {[SIGNALS, INBOX, RUN, MEMORY, APPROVALS, OUTBOX, YOU].map((box) => (
                            <rect
                                key={box.join()}
                                x={box[0]! - 4}
                                y={box[1]! - 4}
                                width={box[2]! + 8}
                                height={box[3]! + 8}
                                rx="14"
                                className="hd-lit"
                                data-show={box === lit || undefined}
                            />
                        ))}
                        {leg >= 0 && LEGS[leg] && !scene.done ? (
                            <Light
                                key={leg}
                                points={LEGS[leg].points}
                                ms={LEGS[leg].ms}
                                playing={scene.playing}
                            />
                        ) : null}
                    </svg>
                </div>
            </div>
            <Playback scene={scene} label="the diagram" />
        </div>
    );
}
