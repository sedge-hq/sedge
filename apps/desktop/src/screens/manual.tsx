// The manual, in the app: the docs sedge carries (`sedge manual --json`), searched as the agents'
// `manual` tool and `sedge manual` search them. The list shows every page and section, or the
// best matches for what's typed; the part picked reads in full beside it.
import { effect, Scroll, signal, Text, View } from 'nsh';
import { Input, TextView } from 'nsh/base';
import { sedgeRun } from '../run';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Header, Muted } from '../ui';

type Entry = { id: string; title: string; text?: string };
type Answer =
    | { parts: Entry[] }
    | { hits: Entry[] }
    | { part: { id: string; title: string; full: string } };

const query = signal('');
const entries = signal<Entry[]>([]);
const reading = signal<{ id: string; title: string; full: string } | null>(null);
const problem = signal('');

async function ask(q: string): Promise<Answer | null> {
    const r = await sedgeRun(['manual', '--json', ...(q.trim() ? [q.trim()] : [])], 20_000).catch(
        () => null,
    );
    if (!r || r.code !== 0) {
        problem.set((r?.stderr || r?.stdout || 'The manual could not be read.').trim());
        return null;
    }
    problem.set('');
    return JSON.parse(r.stdout) as Answer;
}

/** Shows `q`'s matches, or every page with no query. */
export async function searchManual(q: string) {
    query.set(q);
    const answer = await ask(q);
    if (!answer) return;
    if ('part' in answer) {
        entries.set([{ id: answer.part.id, title: answer.part.title }]);
        reading.set(answer.part);
    } else entries.set('parts' in answer ? answer.parts : answer.hits);
}

/** Opens one part in full. */
export async function readPart(id: string) {
    const answer = await ask(id);
    if (answer && 'part' in answer) reading.set(answer.part);
}

export function Manual() {
    effect(() => {
        if (entries().length === 0 && !query()) void searchManual('');
    });
    return (
        <View style={{ flex: 1 }}>
            <Header title="Manual" summary="The docs sedge carries, as its agents read them" />
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <View
                    style={{
                        width: z(320),
                        borderRightWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <View style={{ padding: S.md }}>
                        <Input
                            value={query()}
                            onChange={({ value }) => query.set(value)}
                            onSubmit={() => void searchManual(query())}
                            submitBehavior="submit"
                            placeholder="Search: throttle, timers, approvals…"
                            style={{
                                fontSize: T.ui,
                                paddingHorizontal: S.sm + 2,
                                height: z(30),
                                borderWidth: 1,
                                borderColor: C().border,
                                borderRadius: R.sm,
                                color: C().fg,
                                backgroundColor: C().sunken,
                                placeholderColor: C().fg3,
                            }}
                        />
                    </View>
                    <If when={problem()}>
                        <View style={{ paddingHorizontal: S.md }}>
                            <Text style={{ fontSize: T.meta, color: '#e5534b' }}>{problem()}</Text>
                        </View>
                    </If>
                    <Scroll style={{ flex: 1 }}>
                        <View style={{ paddingHorizontal: S.sm, paddingBottom: S.md, gap: z(1) }}>
                            <Each of={entries()} key={(e: Entry) => e.id}>
                                {(e) => {
                                    const section = () => e().id.includes('#') && !e().text;
                                    const picked = () => reading()?.id === e().id;
                                    return (
                                        <View
                                            role="button"
                                            onPress={() => void readPart(e().id)}
                                            style={{
                                                paddingVertical: z(6),
                                                paddingLeft: section() ? S.lg : S.sm,
                                                paddingRight: S.sm,
                                                borderRadius: R.sm,
                                                gap: z(2),
                                                backgroundColor: picked()
                                                    ? C().selected
                                                    : 'transparent',
                                            }}
                                        >
                                            <Text
                                                style={{
                                                    fontSize: T.ui,
                                                    fontWeight: section() ? '400' : '600',
                                                    color: section() ? C().fg2 : C().fg,
                                                    numberOfLines: 1,
                                                    textOverflow: 'ellipsis',
                                                }}
                                            >
                                                {section()
                                                    ? e().title.split(' › ').pop()!
                                                    : e().title.replace(/`/g, '')}
                                            </Text>
                                            <If when={e().text}>
                                                <Text
                                                    style={{
                                                        fontSize: T.meta,
                                                        color: C().fg3,
                                                        numberOfLines: 2,
                                                        textOverflow: 'ellipsis',
                                                    }}
                                                >
                                                    {e().text!.replace(/[*`]/g, '')}
                                                </Text>
                                            </If>
                                        </View>
                                    );
                                }}
                            </Each>
                            <If when={query().trim() && entries().length === 0 && !problem()}>
                                <Muted>
                                    Nothing matches. Try the manual's own words: throttle, timer,
                                    accounts, sedge doctor.
                                </Muted>
                            </If>
                        </View>
                    </Scroll>
                </View>
                <Scroll style={{ flex: 1 }}>
                    <View
                        style={{
                            padding: S.xl,
                            maxWidth: z(760),
                            width: '100%',
                            alignSelf: 'center',
                            gap: S.md,
                        }}
                    >
                        <If
                            when={reading()}
                            else={
                                <Muted>
                                    Pick a page or a section, or search. The agents read the same
                                    manual with their manual tool, and sedge manual prints it in
                                    Terminal.
                                </Muted>
                            }
                        >
                            <If when={!reading()?.full.trimStart().startsWith('#')}>
                                <Text style={{ fontSize: z(20), fontWeight: '600', color: SEDGE }}>
                                    {reading()?.title.replace(/`/g, '') ?? ''}
                                </Text>
                            </If>
                            <TextView
                                markdown={reading()?.full ?? ''}
                                selectable
                                styles={{
                                    root: { fontSize: T.body, lineHeight: z(23), color: C().fg },
                                }}
                            />
                        </If>
                    </View>
                </Scroll>
            </View>
        </View>
    );
}
