'use client';
import { Logo } from '@/components/logo';
import { Glyph } from './glyph';
import { Playback, Reveal, useTimeline } from './timeline';

/*
 * One event, start to finish, as sedge really handles it: the CI signal fires, the agent's command
 * is held because a signal woke the run (docs/security.md), the request reaches Telegram with its
 * buttons, and approving lets that one call through. The words are the ones sedge sends
 * (packages/daemon/src/host.ts, dispatcher.ts), and Telegram's message loses its buttons and gains
 * a ✓ when one is pressed (packages/telegram).
 */
const COMMAND = 'gh run rerun 4821 --failed && gh run watch 4821';
const FIRED = 1;
const WORKING = 2;
const ASKED = 3;
const REACHING = 4;
const PRESSED = 5;
const APPROVED = 6;
const PASSED = 7;
const AT = [1200, 2300, 3700, 6200, 7100, 7500, 10600];

const NAV = [
    ['gauge', 'Overview'],
    ['inbox', 'Activity'],
    ['signal', 'Signals & channels'],
    ['memory', 'Memory'],
] as const;

export function EventDemo() {
    const scene = useTimeline(AT);
    const { step } = scene;
    const waiting = step >= ASKED && step < APPROVED;
    const running = step >= APPROVED && step < PASSED;
    return (
        <figure className="hd">
            <div
                ref={scene.ref}
                className="hd-stage"
                role="img"
                aria-label="CI fails on the main branch. sedge's ci agent wakes and wants to rerun the failed job, so it asks on Telegram, with Approve and Deny buttons. After you approve, it reruns the job, watches it pass, and tells you."
            >
                <div className="hd-window" aria-hidden="true">
                    <div className="hd-side">
                        <div className="hd-lights">
                            <i />
                            <i />
                            <i />
                            <Logo className="ml-2 h-3 w-auto text-fd-primary" />
                        </div>
                        <p className="hd-item">
                            <Glyph name="newChat" /> New chat
                        </p>
                        <p className="hd-item">
                            <Glyph name="search" /> Search
                        </p>
                        <p className="hd-group">Workspace</p>
                        {NAV.map(([icon, name]) => (
                            <p key={name} className="hd-item">
                                <Glyph name={icon} /> {name}
                                {name === 'Activity' ? (
                                    <span className="hd-count" data-show={waiting || undefined}>
                                        1
                                    </span>
                                ) : null}
                            </p>
                        ))}
                        <p className="hd-group">Agents</p>
                        <p className="hd-item">
                            <Glyph name="agent" /> sedge
                        </p>
                        <p className="hd-item" data-selected>
                            <Glyph name="agent" /> ci
                        </p>
                        <p className="hd-item">
                            <Glyph name="agent" /> research
                        </p>
                        <p className="hd-item hd-foot">
                            <Glyph name="settings" /> Settings
                        </p>
                    </div>
                    <div className="hd-main">
                        <div className="hd-head">
                            <b>ci</b>
                            <span>asks before shell commands · handles ci</span>
                        </div>
                        <div className="hd-thread">
                            <p className="hd-me">
                                When CI on main fails, rerun it once and tell me how it went
                            </p>
                            <p className="hd-say">Watching main of garden-app.</p>
                            <Reveal show={step >= FIRED}>
                                <div className="hd-card">
                                    <p>
                                        <Glyph name="signal" className="text-fd-primary" />
                                        <b>ci fired</b> <small>just now</small>
                                    </p>
                                    <p>
                                        CI failed on main of garden-co/garden-app: test (watering
                                        schedule)
                                    </p>
                                </div>
                            </Reveal>
                            <Reveal show={step === WORKING}>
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
                            <Reveal show={step >= APPROVED}>
                                <p className="hd-tool" data-running={running || undefined}>
                                    <Glyph name="chevronRight" className="size-3" />
                                    <Glyph name="terminal" />
                                    <span>bash&nbsp; {COMMAND}</span>
                                </p>
                            </Reveal>
                            <Reveal show={step >= PASSED}>
                                <p className="hd-say">
                                    It passed the second time, so I'd call it flaky. Nothing to fix.
                                </p>
                            </Reveal>
                        </div>
                        <div className="hd-composer">
                            Message ci
                            <span>Asks first</span>
                        </div>
                    </div>
                </div>

                <div className="hd-phone" aria-hidden="true">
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
                            <Reveal show={step >= ASKED} className="hd-arrive">
                                <div className="hd-in">
                                    Sedge wants to run:
                                    <br />
                                    <br />
                                    bash: {COMMAND}
                                    <br />
                                    <br />
                                    This run was woken by outside content (ci): someone else wrote
                                    what it read.
                                    <Reveal show={step >= APPROVED}>
                                        <span className="block pt-2">✓</span>
                                    </Reveal>
                                </div>
                                <Reveal show={step < APPROVED}>
                                    <p className="hd-keys">
                                        <span data-pressed={step === PRESSED || undefined}>
                                            ✅ Approve
                                            <i
                                                className="hd-finger"
                                                data-show={
                                                    step === REACHING ||
                                                    step === PRESSED ||
                                                    undefined
                                                }
                                                data-down={step === PRESSED || undefined}
                                            />
                                        </span>
                                        <span>❌ Deny</span>
                                    </p>
                                </Reveal>
                            </Reveal>
                            <Reveal show={step >= PASSED} className="hd-arrive">
                                <p className="hd-in">
                                    <b>ci</b>: CI on main passed the second time, so I'd call it
                                    flaky. Nothing to fix.
                                </p>
                            </Reveal>
                        </div>
                    </div>
                </div>
            </div>
            <figcaption className="mt-3 flex items-center justify-between gap-4 text-sm text-fd-muted-foreground">
                <span>The desktop app and Telegram, on the same event.</span>
                <Playback scene={scene} label="the demo" />
            </figcaption>
        </figure>
    );
}
