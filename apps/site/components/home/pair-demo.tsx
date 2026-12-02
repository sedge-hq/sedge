'use client';
import { Logo } from '@/components/logo';
import { Playback, Reveal, useTimeline } from './timeline';

const AT = [900, 1900, 3100, 4600, 5900, 8200];

/** docs/getting-started.md, "Talk to it from your phone": the steps sedge takes, in its order. */
export function PairDemo() {
    const scene = useTimeline(AT);
    const { step } = scene;
    return (
        <div>
            <div
                ref={scene.ref}
                className="hd-terminal"
                role="img"
                aria-label="In the terminal you type: set up telegram. sedge asks before installing the Telegram package, takes the bot token in a hidden field, and gives you a one-time link to open on your phone."
            >
                <div aria-hidden="true">
                    <Logo className="mb-4 h-7 w-auto text-fd-primary" />
                    <Reveal show={step >= 1}>
                        <p className="hd-prompt">set up telegram</p>
                    </Reveal>
                    <Reveal show={step >= 2}>
                        <p>
                            Install @sedge-hq/telegram?{' '}
                            <span className="text-fd-primary">{step >= 3 ? 'Yes' : ''}</span>
                        </p>
                    </Reveal>
                    <Reveal show={step >= 4}>
                        <p>
                            Bot token:{' '}
                            <span className="text-fd-muted-foreground">
                                {step >= 5 ? '••••••••••••••••' : ''}
                            </span>
                        </p>
                    </Reveal>
                    <Reveal show={step >= 6}>
                        <p>Open this link on your phone to pair it:</p>
                        <p className="break-all text-fd-primary">
                            https://t.me/garden_sedge_bot?start=…
                        </p>
                        <p className="text-fd-muted-foreground">
                            It works once, for the next 30 minutes.
                        </p>
                    </Reveal>
                </div>
            </div>
            <div className="mt-2 flex justify-end">
                <Playback scene={scene} label="the terminal demo" />
            </div>
        </div>
    );
}
