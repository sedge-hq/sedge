// The frame of an app's page: width, gutters and rhythm, as a page and as a tile.
import * as React from 'react';
import { cn } from 'cn';
import { useView } from '@/sedge';

/** The page: centred, with sedge's gutters; on a dashboard tile, tight and full width. */
export function Page({ className, ...props }: React.ComponentProps<'main'>) {
    const { tile } = useView();
    return (
        <main
            data-slot="sedge-page"
            className={cn(
                '@container/page mx-auto flex w-full flex-col',
                tile ? 'gap-3 p-3' : 'max-w-6xl gap-6 px-6 pt-6 pb-12',
                className,
            )}
            {...props}
        />
    );
}

/** The page's title, one line on what it shows, and its actions (filters, Updated, a button). */
export function PageHeader({
    title,
    description,
    children,
    className,
}: {
    title: React.ReactNode;
    description?: React.ReactNode;
    children?: React.ReactNode;
    className?: string;
}) {
    const { tile } = useView();
    // A tile has its title above it already.
    if (tile) return null;
    return (
        <header
            data-slot="sedge-page-header"
            className={cn('flex items-start justify-between gap-4', className)}
        >
            <div className="flex min-w-0 flex-col gap-1">
                <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
                {description ? (
                    <p className="text-muted-foreground text-sm">{description}</p>
                ) : null}
            </div>
            {children ? (
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-1">
                    {children}
                </div>
            ) : null}
        </header>
    );
}

/**
 * A row of stats: as many columns as fit, in a count that divides them evenly (four go 4, 2 × 2
 * or 1 × 4, never 3 + 1).
 */
export function StatGrid({ className, children, ...props }: React.ComponentProps<'div'>) {
    const count = React.Children.count(children);
    const columns =
        count % 4 === 0
            ? 'grid-cols-2 @3xl/page:grid-cols-4'
            : count % 3 === 0
              ? 'grid-cols-1 @xl/page:grid-cols-3'
              : count === 2
                ? 'grid-cols-2'
                : count === 1
                  ? 'grid-cols-1'
                  : 'grid-cols-2 @3xl/page:grid-cols-3';
    return (
        <div
            data-slot="sedge-stat-grid"
            className={cn('grid gap-3', columns, className)}
            {...props}
        >
            {children}
        </div>
    );
}

/** Two or three cards side by side on a wide page, stacked on a narrow one. */
export function CardGrid({
    columns = 2,
    className,
    ...props
}: React.ComponentProps<'div'> & { columns?: 2 | 3 }) {
    return (
        <div
            data-slot="sedge-card-grid"
            className={cn(
                'grid grid-cols-1 items-stretch gap-4',
                columns === 3 ? '@3xl/page:grid-cols-3' : '@2xl/page:grid-cols-2',
                className,
            )}
            {...props}
        />
    );
}
