import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
    type ChartConfig,
} from '@/components/ui/chart';
import {
    CardGrid,
    DataTable,
    Page,
    PageHeader,
    Stat,
    StatGrid,
    Updated,
    type ColumnDef,
} from '@/components/sedge';
import { useRecords } from '@/sedge';

type Commit = { title: string; date: string; sha: string; author: string; status: string };

const WAITING = 'Not on production';

const columns: ColumnDef<Commit>[] = [
    { accessorKey: 'date', header: 'Date', meta: { nowrap: true } },
    {
        accessorKey: 'sha',
        header: 'Commit',
        cell: ({ getValue }) => <code className="font-mono text-xs">{getValue<string>()}</code>,
    },
    { accessorKey: 'author', header: 'Author', meta: { nowrap: true } },
    { accessorKey: 'title', header: 'Subject' },
    {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => (
            <Badge variant={getValue() === WAITING ? 'outline' : 'secondary'}>
                {getValue<string>()}
            </Badge>
        ),
    },
];

const byPersonChart = {
    count: { label: 'Commits', color: 'var(--chart-1)' },
} satisfies ChartConfig;
const byDayChart = { count: { label: 'Commits', color: 'var(--chart-2)' } } satisfies ChartConfig;

const tally = <T,>(list: T[], key: (item: T) => string) =>
    Object.entries(Object.groupBy(list, key)).map(([label, items]) => ({
        label,
        count: items!.length,
    }));

export default function App() {
    const commits = useRecords<Commit>();
    const waiting = useMemo(() => commits.filter((c) => c.status === WAITING), [commits]);
    const byPerson = tally(waiting, (c) => c.author).sort((a, b) => b.count - a.count);
    const byDay = tally(waiting, (c) => c.date).sort((a, b) => a.label.localeCompare(b.label));
    const oldest = waiting.map((c) => c.date).sort()[0];

    return (
        <Page>
            <PageHeader
                title="Not shipped"
                description="Commits on main that aren't on production yet."
            >
                <Updated at={Math.max(0, ...commits.map((c) => c.updatedAt))} />
            </PageHeader>

            <StatGrid>
                <Stat
                    label="Not on production"
                    value={waiting.length}
                    note="Commits on main, merges left out"
                />
                <Stat
                    label="Picked with changes"
                    value={commits.length - waiting.length}
                    note="Same subject already on production"
                />
                <Stat
                    label="People with unshipped work"
                    value={new Set(waiting.map((c) => c.author)).size}
                />
                <Stat label="Oldest waiting" value={oldest ?? '–'} />
            </StatGrid>

            <CardGrid>
                <Card>
                    <CardHeader>
                        <CardTitle>Not on production, by person</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <ChartContainer config={byPersonChart} className="aspect-auto h-52 w-full">
                            <BarChart
                                data={byPerson}
                                layout="vertical"
                                margin={{ left: 0, right: 16 }}
                            >
                                <CartesianGrid horizontal={false} />
                                <YAxis
                                    dataKey="label"
                                    type="category"
                                    tickLine={false}
                                    axisLine={false}
                                    width={96}
                                />
                                <XAxis
                                    type="number"
                                    allowDecimals={false}
                                    tickLine={false}
                                    axisLine={false}
                                />
                                <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                                <Bar dataKey="count" fill="var(--color-count)" radius={4} />
                            </BarChart>
                        </ChartContainer>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>Waiting, by day</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <ChartContainer config={byDayChart} className="aspect-auto h-52 w-full">
                            <BarChart data={byDay} margin={{ left: -16 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="label"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                    minTickGap={24}
                                    tickFormatter={(d: string) =>
                                        new Date(d).toLocaleDateString(undefined, {
                                            month: 'short',
                                            day: 'numeric',
                                        })
                                    }
                                />
                                <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
                                <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                                <Bar dataKey="count" fill="var(--color-count)" radius={4} />
                            </BarChart>
                        </ChartContainer>
                    </CardContent>
                </Card>
            </CardGrid>

            <Card>
                <CardHeader>
                    <CardTitle>Commits on main, oldest first</CardTitle>
                </CardHeader>
                <CardContent>
                    <DataTable
                        rows={commits}
                        columns={columns}
                        filters={[
                            { column: 'status', label: 'Status' },
                            { column: 'author', label: 'Person', all: 'Everyone' },
                        ]}
                        search="Search commits"
                        sort="date"
                        numbered
                        empty="Every commit on main is on production."
                    />
                </CardContent>
            </Card>
        </Page>
    );
}
