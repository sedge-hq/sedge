'use client';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { Glyph, type GlyphName } from './glyph';
import { BoardScene, ChordScene, DashScene, Head } from './hero-scenes';
import { Playback, Reveal, useTimeline } from './timeline';

/*
 * The desktop app, four times over, on a loop; the sidebar's selection says where we are.
 *
 * 1. One event, start to finish, as sedge really handles it: the CI signal fires, the agent's
 *    command is held because a signal woke the run (docs/security.md), the request reaches Telegram
 *    with its buttons, and approving lets that one call through. The words are the ones sedge sends
 *    (packages/daemon/src/host.ts, dispatcher.ts), and Telegram's message loses its buttons and gains
 *    a ✓ when one is pressed (packages/telegram).
 * 2. A chat makes an app (save_app), which opens beside the chat as it's saved (apps/desktop/src/pi.ts)
 *    and joins the sidebar's Apps.
 * 3. A board app whose card, dragged to Doing, starts a workflow; its agent writes on the card and
 *    moves it to Done (docs/workflows.md, App).
 * 4. A dashboard: apps as tiles, live.
 *
 * Each scene leaves what it did on screen until the next one covers it, and is put back while hidden.
 */
const COMMAND = 'gh run rerun 4821 --failed && gh run watch 4821';

// Where each scene starts, and the round's length (ms).
const B = 10000;
const C = 19000;
const D = 29500;
const LOOP = 37000;

// 1. CI
const FIRED = 900;
const WORKING = 1800;
const ASKED = 3000;
const REACHING = 4800;
const PRESSED = 5600;
const APPROVED = 6000;
const PASSED = 7800;
const A_RESET = B + 700;

// 2. A chat makes an app
const B_ASK = B + 800;
const B_READ = B + 1600;
const B_SAVE = B + 2300;
const B_MADE = B + 3700;
const B_OPEN = B + 4500;
const B_CHORDS = [B + 5600, B + 6300, B + 7000, B + 7700];
const B_RESET = C + 700;

// 3. A workflow on a board
const C_REACH = C + 900;
const C_LIFT = C + 1800;
const C_MOVE = C + 2000;
const C_DROP = C + 3000;
const C_RUN = C + 3500;
const C_FILTER = C + 4000;
const C_AGENT = C + 4500;
const C_NOTES = C + 6400;
const C_DONE = C + 7900;
const C_RESET = D + 700;

// 4. A dashboard
const D_TICKS = [D + 1800, D + 3000, D + 4200, D + 5400];

const AT = [
    FIRED,
    WORKING,
    ASKED,
    REACHING,
    PRESSED,
    APPROVED,
    PASSED,
    B,
    A_RESET,
    B_ASK,
    B_READ,
    B_SAVE,
    B_MADE,
    B_OPEN,
    ...B_CHORDS,
    C,
    B_RESET,
    C_REACH,
    C_LIFT,
    C_MOVE,
    C_DROP,
    C_RUN,
    C_FILTER,
    C_AGENT,
    C_NOTES,
    C_DONE,
    D,
    C_RESET,
    ...D_TICKS,
].sort((a, b) => a - b);

/** With reduced motion: the first scene, finished. */
const STILL = AT.indexOf(PASSED) + 1;

type Place = 'new' | 'chord-chat' | 'ci' | 'board' | 'garden';

export function EventDemo() {
    const scene = useTimeline(AT, LOOP);
    const step = scene.still ? STILL : scene.step;
    /** Whether `time` has come in this round. */
    const past = (time: number) => step > AT.indexOf(time);
    /** Whether `time` has come, and its scene hasn't been put back yet. */
    const until = (reset: number) => (time: number) => past(time) && !past(reset);
    const a = until(A_RESET);
    const b = until(B_RESET);
    const c = until(C_RESET);

    const inA = !past(B);
    const inB = past(B) && !past(C);
    const inC = past(C) && !past(D);
    const inD = past(D);

    const place: Place = inA
        ? 'ci'
        : inB
          ? past(B_ASK)
              ? 'chord-chat'
              : 'new'
          : inC
            ? 'board'
            : 'garden';

    const waiting = a(ASKED) && !a(APPROVED);
    const running = a(APPROVED) && !a(PASSED);

    return (
        <div className="hd">
            <div
                ref={scene.ref}
                className="hd-stage"
                role="img"
                aria-label="A tour of sedge's desktop app, on a loop. First, CI fails on the main branch: sedge's ci agent wants to rerun the failed job, asks on Telegram with Approve and Deny buttons, and after you approve it reruns the job, watches it pass and tells you. Next, in a chat you ask for a chord pad you can play: sedge makes the app, it opens beside the chat and joins the sidebar, and its pads play chords. Then, on a board app, a card dragged to Doing starts the dev-investigate workflow: its agent writes a diagnosis on the card and moves it to Done. Last, a dashboard of live tiles: a soil moisture gauge, a greenhouse temperature line, a ring of beds watered, a to-do list and the week's harvest."
            >
                <div className="hd-window" data-tall={!inA || undefined} aria-hidden="true">
                    <Sidebar place={place} chat={past(B_ASK)} app={past(B_MADE)} />
                    <div className="hd-main">
                        <section className="hd-scene hd-ci" data-show={inA || undefined}>
                            <Head title="ci" sub="asks before shell commands · handles ci" />
                            <div className="hd-thread">
                                <p className="hd-me">
                                    When CI on main fails, rerun it once and tell me how it went
                                </p>
                                <p className="hd-say">Watching main of garden-app.</p>
                                <Reveal show={a(FIRED)}>
                                    <div className="hd-card">
                                        <p>
                                            <Glyph name="signal" className="text-fd-primary" />
                                            <b>ci fired</b> <small>just now</small>
                                        </p>
                                        <p>
                                            CI failed on main of garden-co/garden-app: test
                                            (watering schedule)
                                        </p>
                                    </div>
                                </Reveal>
                                <Reveal show={a(WORKING) && !a(ASKED)}>
                                    <p className="hd-dots">
                                        <i />
                                        <i />
                                        <i />
                                    </p>
                                </Reveal>
                                <Reveal show={waiting}>
                                    <div className="hd-card" data-held>
                                        <p>
                                            <Glyph name="terminal" className="text-[#d29922]" />
                                            <b>Wants to use bash</b>
                                            <em>outside content</em>
                                        </p>
                                        <code>bash: {COMMAND}</code>
                                        <p className="hd-buttons">
                                            <span data-primary>Approve</span>
                                            <span>Deny</span>
                                        </p>
                                    </div>
                                </Reveal>
                                <Reveal show={a(APPROVED)}>
                                    <p className="hd-tool" data-running={running || undefined}>
                                        <Glyph name="chevronRight" className="size-3" />
                                        <Glyph name="terminal" />
                                        <span>bash&nbsp; {COMMAND}</span>
                                    </p>
                                </Reveal>
                                <Reveal show={a(PASSED)}>
                                    <p className="hd-say">
                                        It passed the second time, so I'd call it flaky. Nothing to
                                        fix.
                                    </p>
                                </Reveal>
                            </div>
                            <div className="hd-composer">
                                Message ci
                                <span>Asks first</span>
                            </div>
                        </section>

                        <ChordScene
                            show={inB}
                            asked={b(B_ASK)}
                            read={b(B_READ)}
                            saving={b(B_SAVE) && !b(B_MADE)}
                            saved={b(B_SAVE)}
                            made={b(B_MADE)}
                            beside={b(B_OPEN)}
                            chord={B_CHORDS.filter(b).length - 1}
                        />
                        <BoardScene
                            show={inC}
                            cursor={c(C_DROP) ? 'gone' : c(C_REACH) ? 'grip' : 'away'}
                            lifted={c(C_LIFT) && !c(C_DROP)}
                            column={c(C_DONE) ? 2 : c(C_MOVE) ? 1 : 0}
                            run={
                                c(C_DONE)
                                    ? 'done'
                                    : c(C_AGENT)
                                      ? 'agent'
                                      : c(C_FILTER)
                                        ? 'filter'
                                        : c(C_RUN)
                                          ? 'start'
                                          : null
                            }
                            notes={c(C_NOTES)}
                        />
                        <DashScene show={inD} tick={D_TICKS.filter(past).length} />
                    </div>
                </div>

                <div className="hd-phone" data-away={!inA || undefined} aria-hidden="true">
                    <div className="hd-screen">
                        <div className="hd-status">
                            <span>16:42</span>
                            <i />
                            <span className="hd-battery" />
                        </div>
                        <div className="hd-chat-head">
                            <span className="hd-avatar">
                                <Logo className="h-3.5 w-auto" />
                            </span>
                            <span>
                                <b>sedge</b>
                                <small>bot</small>
                            </span>
                        </div>
                        <div className="hd-chat">
                            <p className="hd-out">Remind me at 6 to call Mum</p>
                            <p className="hd-in">I'll remind you at 6.</p>
                            <Reveal show={a(ASKED)} className="hd-arrive">
                                <div className="hd-in">
                                    Sedge wants to run:
                                    <br />
                                    <br />
                                    bash: {COMMAND}
                                    <br />
                                    <br />
                                    This run was woken by outside content (ci): someone else wrote
                                    what it read.
                                    <Reveal show={a(APPROVED)}>
                                        <span className="block pt-2">✓</span>
                                    </Reveal>
                                </div>
                                <Reveal show={!a(APPROVED)}>
                                    <p className="hd-keys">
                                        <span
                                            data-pressed={(a(PRESSED) && !a(APPROVED)) || undefined}
                                        >
                                            ✅ Approve
                                            <i
                                                className="hd-finger"
                                                data-show={
                                                    (a(REACHING) && !a(APPROVED)) || undefined
                                                }
                                                data-down={
                                                    (a(PRESSED) && !a(APPROVED)) || undefined
                                                }
                                            />
                                        </span>
                                        <span>❌ Deny</span>
                                    </p>
                                </Reveal>
                            </Reveal>
                            <Reveal show={a(PASSED)} className="hd-arrive">
                                <p className="hd-in">
                                    <b>ci</b>: CI on main passed the second time, so I'd call it
                                    flaky. Nothing to fix.
                                </p>
                            </Reveal>
                        </div>
                    </div>
                </div>
            </div>
            <Playback scene={scene} label="the demo" />
        </div>
    );
}

/**
 * The app's sidebar (apps/desktop/src/sidebar.tsx): New chat, Search and the filter fixed at the
 * top, then collapsible sections, then Settings with sedge's state as a dot. `chat` and `app` are the
 * second scene's chat and the app it made.
 */
function Sidebar({ place, chat, app }: { place: Place; chat: boolean; app: boolean }) {
    return (
        <div className="hd-side">
            <div className="hd-lights">
                <i />
                <i />
                <i />
                <Logo className="ml-2 h-3 w-auto text-fd-primary" />
                <Glyph name="sidebar" className="ml-auto" />
            </div>
            <Row icon="newChat" label="New chat" selected={place === 'new'} />
            <Row icon="thread" label="Search" />
            <div className="hd-filter">
                <Glyph name="search" />
                <span>Filter</span>
                <Glyph name="sliders" />
            </div>
            <div className="hd-sections">
                <Section label="Workspace" open={false} />
                <Section label="Agents" />
                <Row icon="agent" label="sedge" />
                <Row icon="agent" label="ci" selected={place === 'ci'} />
                <Row icon="agent" label="research" />
                <Section label="Apps" />
                <Row icon="gauge" label="Garden" selected={place === 'garden'} />
                <Row icon="panel" label="Dev board" selected={place === 'board'} />
                <Row icon="panel" label="Floor plan studio" />
                <Reveal show={app}>
                    <Row icon="panel" label="Chord pad" />
                </Reveal>
                <Section label="Projects" />
                <Row icon="folder" label="garden-app">
                    <Glyph name="chevronRight" className="hd-trail" />
                </Row>
                <Section label="Today" />
                <Reveal show={chat}>
                    <Row label="Chord pad" selected={place === 'chord-chat'} />
                </Reveal>
                <Row label="Why do the tests fail?" />
                <Row label="Garden 0.9 release notes" />
            </div>
            <div className="hd-foot">
                <Row icon="settings" label="Settings">
                    <i className="hd-dot" />
                </Row>
            </div>
        </div>
    );
}

function Row({
    icon,
    label,
    selected,
    children,
}: {
    icon?: GlyphName;
    label: string;
    selected?: boolean;
    children?: ReactNode;
}) {
    return (
        <p className="hd-item" data-selected={selected || undefined}>
            {icon ? <Glyph name={icon} /> : null}
            <span>{label}</span>
            {children}
        </p>
    );
}

function Section({ label, open = true }: { label: string; open?: boolean }) {
    return (
        <p className="hd-group">
            {label}
            <Glyph name={open ? 'chevronDown' : 'chevronRight'} className="hd-trail" />
        </p>
    );
}
