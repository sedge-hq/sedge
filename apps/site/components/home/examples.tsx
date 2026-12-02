'use client';
import Link from 'next/link';
import { type KeyboardEvent, useId, useRef, useState } from 'react';

/** Each is from docs/use-cases.md: what you'd type, what sedge sets up, and what you get. */
const EXAMPLES = [
    {
        name: 'A price',
        ask: 'Tell me when the green kettle drops under £50: https://shop.example/kettle',
        setup: 'Watches the price on that page.',
        get: 'The kettle is £44.99 (it was £59.99).',
        anchor: 'a-price-drops',
    },
    {
        name: 'Your logs',
        ask: 'Our API logs to /var/log/api/errors.log. If errors jump to well above normal, find out what changed.',
        setup: 'Counts error lines every 5 minutes and keeps a running average.',
        get: 'Errors went from about 4 to 58 per 5 minutes at 14:10, all TimeoutError from the payments client. The deploy at 14:05 changed its timeout from 30s to 3s.',
        anchor: 'errors-climbing-in-your-logs',
    },
    {
        name: 'A plant',
        ask: "I've got a sensor in the basil pot at http://plant.local/reading. Tell me when the soil gets dry, and offer to run the pump.",
        setup: 'Writes a small signal for your sensor, and shows it to you before it runs.',
        get: 'The basil is at 24% moisture and 31 °C. Water it?',
        buttons: ['Water', 'Not now'],
        anchor: 'keep-the-plants-alive',
    },
    {
        name: 'A dependency',
        ask: "When there's a new release of drizzle-orm, check whether it breaks anything for us.",
        setup: "Follows the project's releases, and reads each one against your repository.",
        get: 'The new release renames a function we call in 3 files. Want a branch with the change?',
        anchor: 'a-dependency-releases',
    },
    {
        name: 'A reminder',
        ask: 'Remind me Sunday at 6 to call Mum. She had the hospital appointment on Friday.',
        setup: 'Sets a timer. Nothing to connect.',
        get: "Call Mum: ask how Friday's appointment went.",
        anchor: 'a-reminder-that-remembers-why',
    },
] as const;

export function Examples() {
    const [selected, setSelected] = useState(0);
    const tabs = useRef<Array<HTMLButtonElement | null>>([]);
    const id = useId();
    const onKeyDown = (event: KeyboardEvent) => {
        const last = EXAMPLES.length - 1;
        const next = {
            ArrowDown: selected === last ? 0 : selected + 1,
            ArrowRight: selected === last ? 0 : selected + 1,
            ArrowUp: selected === 0 ? last : selected - 1,
            ArrowLeft: selected === 0 ? last : selected - 1,
            Home: 0,
            End: last,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setSelected(next);
        tabs.current[next]?.focus();
    };
    return (
        <div className="grid gap-4 md:grid-cols-[11rem_1fr] md:gap-8">
            <div
                role="tablist"
                aria-label="Examples"
                onKeyDown={onKeyDown}
                className="flex flex-wrap gap-1 md:flex-col"
            >
                {EXAMPLES.map((example, i) => (
                    <button
                        key={example.name}
                        ref={(element) => {
                            tabs.current[i] = element;
                        }}
                        type="button"
                        role="tab"
                        id={`${id}-tab-${i}`}
                        aria-selected={i === selected}
                        aria-controls={`${id}-panel-${i}`}
                        tabIndex={i === selected ? 0 : -1}
                        onClick={() => setSelected(i)}
                        className="rounded-lg px-3 py-2 text-left text-fd-muted-foreground hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring aria-selected:bg-fd-card aria-selected:font-medium aria-selected:text-fd-foreground"
                    >
                        {example.name}
                    </button>
                ))}
            </div>
            <div className="grid rounded-2xl border bg-fd-card">
                {EXAMPLES.map((example, i) => (
                    <div
                        key={example.name}
                        role="tabpanel"
                        id={`${id}-panel-${i}`}
                        aria-labelledby={`${id}-tab-${i}`}
                        data-show={i === selected || undefined}
                        inert={i !== selected}
                        className="hd-example"
                    >
                        <p className="hd-ask">{example.ask}</p>
                        <p className="hd-setup">{example.setup}</p>
                        <div className="hd-get">
                            <p>{example.get}</p>
                            {'buttons' in example ? (
                                <p className="mt-2 flex gap-2 text-sm font-medium">
                                    {example.buttons.map((button) => (
                                        <span
                                            key={button}
                                            className="rounded-md border px-3 py-1 text-fd-foreground"
                                        >
                                            {button}
                                        </span>
                                    ))}
                                </p>
                            ) : null}
                        </div>
                        <Link
                            href={`/docs/use-cases#${example.anchor}`}
                            className="mt-auto pt-2 text-sm text-fd-muted-foreground underline decoration-fd-border underline-offset-4 hover:text-fd-foreground"
                        >
                            How this one works
                        </Link>
                    </div>
                ))}
            </div>
        </div>
    );
}
