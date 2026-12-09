// One number that matters: its label, the value large, its change, and a line of context.
import * as React from 'react';
import { cn } from 'cn';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

export type StatProps = {
    label: React.ReactNode;
    value: React.ReactNode;
    /** `+12%`, `-3`: shown green when it's going the good way, red otherwise. */
    change?: string;
    /** Which way is good: `up` (sales) or `down` (errors, costs). Default `up`. */
    good?: 'up' | 'down';
    note?: React.ReactNode;
    className?: string;
};

export function Stat({ label, value, change, good = 'up', note, className }: StatProps) {
    const rising = change ? !change.trim().startsWith('-') : true;
    const fine = good === 'up' ? rising : !rising;
    return (
        <div
            data-slot="sedge-stat"
            className={cn(
                'bg-card text-card-foreground ring-foreground/10 flex flex-col gap-1 rounded-xl px-4 py-3 ring-1',
                className,
            )}
        >
            <div data-slot="sedge-stat-label" className="text-muted-foreground text-xs font-medium">
                {label}
            </div>
            <div className="flex items-baseline gap-2">
                <span
                    data-slot="sedge-stat-value"
                    className="text-2xl leading-tight font-semibold tracking-tight tabular-nums"
                >
                    {value ?? '–'}
                </span>
                {change ? (
                    <span
                        className={cn(
                            'inline-flex items-center text-xs font-medium',
                            fine
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400',
                        )}
                    >
                        {rising ? (
                            <ArrowUpRight className="size-3.5" />
                        ) : (
                            <ArrowDownRight className="size-3.5" />
                        )}
                        {change.replace(/^[+-]/, '')}
                    </span>
                ) : null}
            </div>
            {note ? (
                <div data-slot="sedge-stat-note" className="text-muted-foreground text-xs">
                    {note}
                </div>
            ) : null}
        </div>
    );
}
