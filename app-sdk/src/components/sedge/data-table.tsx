// A table of rows: sortable headings, filters by a column's values, search, a count, and pages
// for long lists. TanStack Table underneath, shadcn's table on top.
import * as React from 'react';
import {
    type ColumnDef,
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    type SortingState,
    useReactTable,
} from '@tanstack/react-table';
import { cn } from 'cn';
import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useView } from '@/sedge';

export type { ColumnDef } from '@tanstack/react-table';

type Meta = { align?: 'left' | 'right'; nowrap?: boolean; className?: string };

export type DataTableProps<Row> = {
    rows: Row[];
    columns: ColumnDef<Row, any>[];
    /** Column ids to filter by, each a select of its values ("All", then each value). */
    filters?: { column: string; label: string; all?: string }[];
    /** Show a search box over every column; its placeholder. */
    search?: string;
    /** The first sort: a column id, `-id` for descending. */
    sort?: string;
    /** Rows per page; leave out to show them all. */
    pageSize?: number;
    /** Numbered rows. */
    numbered?: boolean;
    empty?: React.ReactNode;
    onRowClick?: (row: Row) => void;
    className?: string;
};

export function DataTable<Row>({
    rows,
    columns,
    filters = [],
    search,
    sort,
    pageSize,
    numbered,
    empty = 'Nothing here yet.',
    onRowClick,
    className,
}: DataTableProps<Row>) {
    const { tile } = useView();
    const [sorting, setSorting] = React.useState<SortingState>(
        sort ? [{ id: sort.replace(/^-/, ''), desc: sort.startsWith('-') }] : [],
    );
    const [query, setQuery] = React.useState('');
    const [picked, setPicked] = React.useState<Record<string, string>>({});
    const columnFilters = React.useMemo(
        () =>
            Object.entries(picked)
                .filter(([, v]) => v !== '')
                .map(([id, value]) => ({ id, value })),
        [picked],
    );
    const table = useReactTable({
        data: rows,
        columns: columns.map((c) => ({ filterFn: 'equalsString', ...c })),
        state: { sorting, globalFilter: query, columnFilters },
        onSortingChange: setSorting,
        onGlobalFilterChange: setQuery,
        globalFilterFn: 'includesString',
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        ...(pageSize
            ? {
                  getPaginationRowModel: getPaginationRowModel(),
                  initialState: { pagination: { pageIndex: 0, pageSize } },
              }
            : {}),
    });
    const shown = table.getFilteredRowModel().rows.length;
    const toolbar = !tile && (filters.length > 0 || search !== undefined);
    const visible = table.getRowModel().rows;
    const offset = pageSize ? table.getState().pagination.pageIndex * pageSize : 0;

    return (
        <div data-slot="sedge-data-table" className={cn('flex min-w-0 flex-col gap-3', className)}>
            {toolbar ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {filters.map((f) => {
                        const values = [
                            ...new Set(
                                rows
                                    .map((r) => (r as Record<string, unknown>)[f.column])
                                    .filter((v) => v !== undefined && v !== null && v !== '')
                                    .map(String),
                            ),
                        ].sort((a, b) => a.localeCompare(b));
                        return (
                            <label
                                key={f.column}
                                className="text-muted-foreground flex items-center gap-2 text-sm"
                            >
                                {f.label}
                                <NativeSelect
                                    size="sm"
                                    value={picked[f.column] ?? ''}
                                    onChange={(e) =>
                                        setPicked((p) => ({ ...p, [f.column]: e.target.value }))
                                    }
                                >
                                    <NativeSelectOption value="">
                                        {f.all ?? 'All'}
                                    </NativeSelectOption>
                                    {values.map((v) => (
                                        <NativeSelectOption key={v} value={v}>
                                            {v}
                                        </NativeSelectOption>
                                    ))}
                                </NativeSelect>
                            </label>
                        );
                    })}
                    {search !== undefined ? (
                        <InputGroup className="w-56">
                            <InputGroupAddon>
                                <Search />
                            </InputGroupAddon>
                            <InputGroupInput
                                aria-label={search || 'Search'}
                                placeholder={search || 'Search'}
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                            />
                        </InputGroup>
                    ) : null}
                    <span className="text-muted-foreground ml-auto text-sm tabular-nums">
                        {shown} shown
                    </span>
                </div>
            ) : null}
            <Table>
                <TableHeader>
                    {table.getHeaderGroups().map((group) => (
                        <TableRow key={group.id} className="hover:bg-transparent">
                            {numbered ? (
                                <TableHead className="text-muted-foreground w-10 text-right">
                                    #
                                </TableHead>
                            ) : null}
                            {group.headers.map((header) => {
                                const meta = (header.column.columnDef.meta ?? {}) as Meta;
                                const sorted = header.column.getIsSorted();
                                return (
                                    <TableHead
                                        key={header.id}
                                        aria-sort={
                                            sorted === 'asc'
                                                ? 'ascending'
                                                : sorted === 'desc'
                                                  ? 'descending'
                                                  : undefined
                                        }
                                        className={cn(
                                            'text-muted-foreground font-medium',
                                            meta.align === 'right' && 'text-right',
                                            meta.className,
                                        )}
                                    >
                                        {header.isPlaceholder ? null : header.column.getCanSort() ? (
                                            <button
                                                type="button"
                                                className={cn(
                                                    'hover:text-foreground inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                                    meta.align === 'right' && 'flex-row-reverse',
                                                    sorted && 'text-foreground',
                                                )}
                                                onClick={header.column.getToggleSortingHandler()}
                                            >
                                                {flexRender(
                                                    header.column.columnDef.header,
                                                    header.getContext(),
                                                )}
                                                {sorted === 'asc' ? (
                                                    <ArrowUp className="size-3.5" />
                                                ) : sorted === 'desc' ? (
                                                    <ArrowDown className="size-3.5" />
                                                ) : (
                                                    <ChevronsUpDown className="size-3.5 opacity-40" />
                                                )}
                                            </button>
                                        ) : (
                                            flexRender(
                                                header.column.columnDef.header,
                                                header.getContext(),
                                            )
                                        )}
                                    </TableHead>
                                );
                            })}
                        </TableRow>
                    ))}
                </TableHeader>
                <TableBody>
                    {visible.length ? (
                        visible.map((row, i) => (
                            <TableRow
                                key={row.id}
                                className={cn(onRowClick && 'cursor-pointer')}
                                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                            >
                                {numbered ? (
                                    <TableCell className="text-muted-foreground text-right tabular-nums">
                                        {offset + i + 1}
                                    </TableCell>
                                ) : null}
                                {row.getVisibleCells().map((cell) => {
                                    const meta = (cell.column.columnDef.meta ?? {}) as Meta;
                                    return (
                                        <TableCell
                                            key={cell.id}
                                            className={cn(
                                                'align-top',
                                                meta.align === 'right'
                                                    ? 'text-right tabular-nums'
                                                    : 'whitespace-normal',
                                                meta.nowrap && 'whitespace-nowrap',
                                                meta.className,
                                            )}
                                        >
                                            {flexRender(
                                                cell.column.columnDef.cell,
                                                cell.getContext(),
                                            )}
                                        </TableCell>
                                    );
                                })}
                            </TableRow>
                        ))
                    ) : (
                        <TableRow className="hover:bg-transparent">
                            <TableCell
                                colSpan={columns.length + (numbered ? 1 : 0)}
                                className="text-muted-foreground h-24 text-center"
                            >
                                {empty}
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
            {pageSize && table.getPageCount() > 1 ? (
                <div className="flex items-center justify-end gap-2">
                    <span className="text-muted-foreground mr-2 text-sm tabular-nums">
                        Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => table.previousPage()}
                        disabled={!table.getCanPreviousPage()}
                    >
                        Previous
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => table.nextPage()}
                        disabled={!table.getCanNextPage()}
                    >
                        Next
                    </Button>
                </div>
            ) : null}
        </div>
    );
}
