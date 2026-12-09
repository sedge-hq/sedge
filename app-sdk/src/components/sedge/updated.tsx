// "Updated 3 min. ago", kept current; for a source, its error, and a click asks it again.
import * as React from 'react';
import { cn } from 'cn';
import { RefreshCw } from 'lucide-react';
import { ago, useSource } from '@/sedge';

export function Updated({
    source,
    at,
    className,
}: {
    source?: string;
    at?: number;
    className?: string;
}) {
    const [, tick] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        const timer = setInterval(tick, 30_000);
        return () => clearInterval(timer);
    }, []);
    const from = useSource(source ?? '');
    const [busy, setBusy] = React.useState(false);
    const when = source ? from.at : at;
    const text =
        source && from.error
            ? `Couldn't refresh: ${from.error}`
            : when
              ? `Updated ${ago(when)}`
              : 'Loading…';
    const style = cn(
        'text-muted-foreground inline-flex items-center gap-1.5 text-sm whitespace-nowrap',
        source && from.error && 'text-amber-600 dark:text-amber-400',
        className,
    );
    if (!source) return <span className={style}>{text}</span>;
    return (
        <button
            type="button"
            aria-label={`${text}. Refresh`}
            className={cn(
                style,
                'hover:text-foreground focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2',
            )}
            onClick={() => {
                setBusy(true);
                void from.refresh().finally(() => setBusy(false));
            }}
        >
            <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
            {text}
        </button>
    );
}
