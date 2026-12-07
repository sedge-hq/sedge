'use client';
import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { Glyph } from './glyph';
import { Reveal } from './timeline';

/*
 * The hero's later scenes (event-demo.tsx drives them): a chat that makes an app, a board app that
 * starts a workflow, and a dashboard. Each takes what has happened so far as plain values.
 */

/** A screen's header, as the app draws it: its title over a line about it, its actions on the right. */
export function Head({
    title,
    sub,
    children,
}: {
    title: ReactNode;
    sub: ReactNode;
    children?: ReactNode;
}) {
    return (
        <div className="hd-head">
            <div>
                <b>{title}</b>
                <span>{sub}</span>
            </div>
            {children ? <div className="hd-actions">{children}</div> : null}
        </div>
    );
}

/** One of two words in the same place, crossfading. */
function Swap({ on, off, show }: { on: ReactNode; off: ReactNode; show: boolean }) {
    return (
        <span className="hd-swap" data-on={show || undefined}>
            <span>{off}</span>
            <span>{on}</span>
        </span>
    );
}

function AskSedge() {
    return (
        <>
            <Glyph name="replay" className="hd-icon-button" />
            <span className="hd-button">Ask sedge</span>
        </>
    );
}

// ── 2. A chat makes an app ──

/** The chords on the pad, with their notes; the first four are what gets played. */
const CHORDS = [
    ['C', 'C E G', '#d9895b'],
    ['Am', 'A C E', '#e2b552'],
    ['F', 'F A C', '#94ae8b'],
    ['G', 'G B D', '#7f95ab'],
    ['Dm', 'D F A', '#e7c2a6'],
    ['Em', 'E G B', '#eed49a'],
    ['G7', 'G B D F', '#c3d2bd'],
    ['C/E', 'E G C', '#bccad7'],
] as const;
/** The keys that play them. */
const KEYS = 'ASDFGHJK';

export function ChordScene({
    show,
    asked,
    read,
    saving,
    saved,
    made,
    beside,
    chord,
}: {
    show: boolean;
    asked: boolean;
    read: boolean;
    saving: boolean;
    saved: boolean;
    made: boolean;
    beside: boolean;
    chord: number;
}) {
    return (
        <section className="hd-scene hd-split" data-show={show || undefined}>
            <div className="hd-chatcol">
                <Head title={<Swap off="New chat" on="Chord pad" show={asked} />} sub="sedge" />
                <div className="hd-thread">
                    <Reveal show={asked} className="hd-arrive">
                        <p className="hd-me">Make me a chord pad I can play</p>
                    </Reveal>
                    <Reveal show={read}>
                        <p className="hd-tool">
                            <Glyph name="chevronRight" className="size-3" />
                            <Glyph name="file" />
                            <span>read&nbsp; skills/sedge-apps/SKILL.md</span>
                        </p>
                    </Reveal>
                    <Reveal show={saved}>
                        <p className="hd-tool" data-running={saving || undefined}>
                            <Glyph name="chevronRight" className="size-3" />
                            <Glyph name="panel" />
                            <span>save_app&nbsp; chord-pad</span>
                        </p>
                    </Reveal>
                    <Reveal show={made}>
                        <p className="hd-say hd-made-say">
                            Here it is: eight chords on pads and a tone knob. Click a pad, or play
                            it from A to K.
                        </p>
                        <div className="hd-made" data-beside={beside || undefined}>
                            <Glyph name="panel" />
                            <span className="hd-made-text">
                                <b>Chord pad</b>
                                <small>
                                    App<span> · open beside</span>
                                </small>
                            </span>
                            <span className="hd-open" data-shown={beside || undefined}>
                                <span>Open</span>
                                <span>Shown</span>
                            </span>
                            <Glyph name="output" className="hd-icon-button" />
                        </div>
                    </Reveal>
                </div>
                <div className="hd-composer">
                    Message sedge
                    <span>Asks first</span>
                </div>
            </div>
            <div className="hd-beside" data-show={beside || undefined}>
                <div className="hd-beside-body">
                    <div className="hd-beside-head">
                        <Glyph name="panel" />
                        <b>Chord pad</b>
                        <Glyph name="replay" className="hd-icon-button" />
                        <Glyph name="output" className="hd-icon-button" />
                        <Glyph name="x" className="hd-icon-button" />
                    </div>
                    <div className="hd-app">
                        <ChordPad chord={chord} />
                    </div>
                </div>
            </div>
        </section>
    );
}

/** The app sedge made: a small instrument, cream with coloured pads. */
function ChordPad({ chord }: { chord: number }) {
    const playing = CHORDS[chord];
    return (
        <div className="hd-pad">
            <div className="hd-pad-top">
                <span>Chord pad</span>
                <span>No. 1</span>
            </div>
            <div className="hd-pad-mid">
                <div className="hd-lcd">
                    {playing ? (
                        <span key={chord}>
                            <b>{playing[0]}</b>
                            <small>{playing[1]}</small>
                        </span>
                    ) : (
                        <span>
                            <small>Ready</small>
                        </span>
                    )}
                </div>
                <div className="hd-knob">
                    <i />
                </div>
            </div>
            <div className="hd-pads">
                {CHORDS.map(([name, , color], i) => (
                    <span
                        key={name}
                        data-lit={i === chord || undefined}
                        style={{ '--pad': color } as CSSProperties}
                    >
                        <small>{KEYS[i]}</small>
                        {name}
                    </span>
                ))}
            </div>
        </div>
    );
}

// ── 3. A workflow on a board ──

type Run = 'start' | 'filter' | 'agent' | 'done' | null;

const STEPS = [
    ['start', 'Start'],
    ['filter', 'Filter'],
    ['agent', 'Agent'],
] as const;

export function BoardScene({
    show,
    cursor,
    lifted,
    column,
    run,
    notes,
}: {
    show: boolean;
    cursor: 'away' | 'grip' | 'gone';
    lifted: boolean;
    column: 0 | 1 | 2;
    run: Run;
    notes: boolean;
}) {
    const reached = run ? (run === 'done' ? 3 : STEPS.findIndex(([id]) => id === run)) : -1;
    const columns = [
        ['To do', column === 0 ? 2 : 1],
        ['Doing', column === 1 ? 1 : 0],
        ['Done', column === 2 ? 2 : 1],
    ] as const;
    return (
        <section className="hd-scene" data-show={show || undefined}>
            <Head title="Dev board" sub="Issue intake and engineering triage">
                <AskSedge />
            </Head>
            <div className="hd-board-page">
                <div className="hd-board-title">
                    <small>Engineering / triage</small>
                    <b>Development board</b>
                    <span>
                        Move a report to Doing for a diagnosis. Done means the plan is ready.
                    </span>
                </div>
                <div className="hd-board">
                    {columns.map(([name, count], i) => (
                        <div
                            key={name}
                            className="hd-col"
                            data-active={(i === 1 && column === 1) || undefined}
                        >
                            <p className="hd-col-head">
                                {name}
                                <span>{count}</span>
                            </p>
                            {i === 0 ? (
                                <Card
                                    source="Bug tracker · bugs"
                                    title="Login page flashes before redirect"
                                />
                            ) : i === 1 ? (
                                <p className="hd-empty" data-hidden={column === 1 || undefined}>
                                    No cards here
                                </p>
                            ) : (
                                <Card source="Smoke test" title="Empty search shows a blank page" />
                            )}
                        </div>
                    ))}
                    <div
                        className="hd-mover"
                        data-lifted={lifted || undefined}
                        style={
                            {
                                '--col': column,
                                '--row': column === 1 ? 0 : 1,
                            } as CSSProperties
                        }
                    >
                        <Card source="Bug tracker · bugs" title="CSV export drops the last row">
                            <Reveal show={notes}>
                                <span className="hd-notes">
                                    <small>Agent notes</small>
                                    <span className="hd-long">
                                        The export loop stops at length − 1, so the last row never
                                        goes out. Fix: loop to the end, and test a one-row table.
                                    </span>
                                    <span className="hd-short">
                                        Stops a row early. Fix the loop.
                                    </span>
                                </span>
                            </Reveal>
                        </Card>
                        <Pointer at={cursor} />
                    </div>
                </div>
                <div className="hd-run" data-show={run ? true : undefined}>
                    <p>
                        <Glyph name="workflow" />
                        <b>dev-investigate</b>
                        <Swap off="started" on="done" show={run === 'done'} />
                    </p>
                    <p className="hd-steps">
                        {STEPS.map(([id, label], i) => (
                            <Fragment key={id}>
                                {i > 0 ? <i data-lit={reached >= i || undefined} /> : null}
                                <span
                                    data-lit={reached >= i || undefined}
                                    data-busy={(run === id && id === 'agent') || undefined}
                                >
                                    {label}
                                </span>
                            </Fragment>
                        ))}
                    </p>
                </div>
            </div>
        </section>
    );
}

function Card({
    source,
    title,
    children,
}: {
    source: string;
    title: string;
    children?: ReactNode;
}) {
    return (
        <div className="hd-kcard">
            <small>{source}</small>
            <b>{title}</b>
            {children}
        </div>
    );
}

/** macOS's arrow (the same one the stageshow kit draws); its tip is the hotspot. */
function Pointer({ at }: { at: 'away' | 'grip' | 'gone' }) {
    return (
        <svg className="hd-pointer" data-at={at} width="24" height="24" viewBox="0 0 32 32">
            <g transform="translate(10 7)">
                <path
                    d="m6.148 18.473 1.863-1.003 1.615-.839-2.568-4.816h4.332l-11.379-11.408v16.015l3.316-3.221z"
                    fill="#fff"
                />
                <path
                    d="m6.431 17 1.765-.941-2.775-5.202h3.604l-8.025-8.043v11.188l2.53-2.442z"
                    fill="#000"
                />
            </g>
        </svg>
    );
}

// ── 4. A dashboard ──

const MOISTURE = [42, 44, 43, 46, 45];
const TEMPS = [
    19.8, 20.1, 20.4, 20.2, 20.6, 20.9, 21.1, 20.8, 21.0, 21.3, 21.2, 21.4, 21.6, 21.5, 21.8, 21.7,
];
/** Points on screen at once. */
const SHOWN = 12;
const SPARK = { w: 240, h: 64, min: 19.4, max: 22 };
const STEP = SPARK.w / (SHOWN - 1);
const sparkY = (t: number) => SPARK.h - ((t - SPARK.min) / (SPARK.max - SPARK.min)) * SPARK.h;
const LINE = TEMPS.map(
    (t, i) => `${i ? 'L' : 'M'}${(i * STEP).toFixed(1)} ${sparkY(t).toFixed(1)}`,
).join(' ');
const AREA = `${LINE} L${((TEMPS.length - 1) * STEP).toFixed(1)} ${SPARK.h} L0 ${SPARK.h} Z`;

export function DashScene({ show, tick }: { show: boolean; tick: number }) {
    const moisture = show ? (MOISTURE[tick] ?? 45) : 0;
    const temp = TEMPS[tick + SHOWN - 1] ?? 21.7;
    const watered = tick >= 2 ? 4 : 3;
    return (
        <section className="hd-scene" data-show={show || undefined}>
            <Head title="Garden" sub="A dashboard: apps as tiles.">
                <span className="hd-button">
                    <Glyph name="plus" />
                    Add tile
                </span>
                <AskSedge />
            </Head>
            <div className="hd-dash">
                <Tile title="Soil moisture" index={0} className="hd-t-gauge">
                    <svg viewBox="0 0 120 70" className="hd-gauge">
                        <path d="M12 62a48 48 0 0 1 96 0" className="hd-gauge-track" />
                        <path
                            d="M12 62a48 48 0 0 1 96 0"
                            className="hd-gauge-fill"
                            pathLength={100}
                            style={{ strokeDasharray: `${moisture} 100` }}
                        />
                        <g
                            style={{ transform: `rotate(${(moisture / 100) * 180 - 90}deg)` }}
                            className="hd-needle"
                        >
                            <path d="M60 62V24" />
                        </g>
                        <circle cx="60" cy="62" r="4" className="hd-hub" />
                    </svg>
                    <p className="hd-reading">
                        <Rolling value={`${moisture}`} />%<small>beds 1 to 4</small>
                    </p>
                </Tile>
                <Tile title="Greenhouse" index={1} className="hd-t-spark">
                    <p className="hd-reading">
                        <Rolling value={temp.toFixed(1)} /> °C<small>last hour</small>
                    </p>
                    <svg
                        viewBox={`0 -6 ${SPARK.w} ${SPARK.h + 12}`}
                        preserveAspectRatio="none"
                        className="hd-spark"
                    >
                        <defs>
                            <linearGradient id="hd-spark-fade" x1="0" x2="0" y1="0" y2="1">
                                <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
                                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                            </linearGradient>
                        </defs>
                        <g style={{ translate: `${-tick * STEP}px 0` }}>
                            <path d={AREA} className="hd-spark-area" fill="url(#hd-spark-fade)" />
                            <path d={LINE} className="hd-spark-line" />
                        </g>
                    </svg>
                </Tile>
                <Tile title="Watered today" index={2} className="hd-t-ring">
                    <svg viewBox="0 0 64 64" className="hd-ring">
                        <circle cx="32" cy="32" r="26" className="hd-ring-track" />
                        <circle
                            cx="32"
                            cy="32"
                            r="26"
                            pathLength={100}
                            className="hd-ring-fill"
                            style={{ strokeDasharray: `${show ? watered * 25 : 0} 100` }}
                        />
                    </svg>
                    <p className="hd-ring-label">
                        <b>
                            <Rolling value={`${watered}`} /> of 4
                        </b>
                        <small>beds watered</small>
                    </p>
                </Tile>
                <Tile title="Next up" index={3} className="hd-t-list">
                    <ul className="hd-todo">
                        <li data-done={tick >= 2 || undefined}>
                            <i>
                                <Glyph name="check" />
                            </i>
                            Water bed 4<small>18:00</small>
                        </li>
                        <li>
                            <i />
                            Harvest basil<small>Thu</small>
                        </li>
                        <li>
                            <i />
                            Turn compost<small>Sat</small>
                        </li>
                    </ul>
                </Tile>
                <Tile title="Harvest this week" index={4} className="hd-t-big">
                    <p className="hd-big">
                        4.2<small>kg</small>
                    </p>
                    <p className="hd-up">+0.6 kg since Monday</p>
                </Tile>
            </div>
        </section>
    );
}

function Tile({
    title,
    index,
    className,
    children,
}: {
    title: string;
    index: number;
    className: string;
    children: ReactNode;
}) {
    return (
        <div className={`hd-tile ${className}`} style={{ '--i': index } as CSSProperties}>
            <p className="hd-tile-head">
                {title}
                <Glyph name="more" />
            </p>
            <div className="hd-tile-body">{children}</div>
        </div>
    );
}

/** A number that rises into place when it changes. */
function Rolling({ value }: { value: string }) {
    return (
        <span className="hd-rolling" key={value}>
            {value}
        </span>
    );
}
