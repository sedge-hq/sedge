// The side panel of a project's chat, rooted at the project's folder: its files (a tree, a preview,
// and "Mention" to put one in the message), its changes (git status and each file's diff), the
// chat's tool output, and a terminal that runs one command at a time in the folder (NSH's process
// API has no pseudo-terminal, so it's commands and their output, not a live shell).
import { Scroll, signal, Text, View } from 'nsh';
import { DiffView, Input, TextView } from 'nsh/base';
import { config } from './config';
import { Paths } from 'sedge-native';
import { listFiles, mention, type Entry } from './files';
import { Icon, type IconName } from './glyphs';
import { projectName, sh } from './projects';
import type { Item } from './pi';
import { BAR } from './shell';
import { pi } from './store';

type Tool = Extract<Item, { kind: 'tool' }>;
import { C, R, S, SEDGE, T, z, DANGER } from './theme';
import { IconButton, tip } from './ui';

export const panelOpen = signal(false);
export const panelTab = signal<'Files' | 'Changes' | 'Output' | 'Terminal'>('Files');
const TABS: Array<['Files' | 'Changes' | 'Output' | 'Terminal', IconName]> = [
    ['Files', 'folder'],
    ['Changes', 'diff'],
    ['Output', 'output'],
    ['Terminal', 'terminal'],
];

const fence = (lang: string, body: string) =>
    `\`\`\`${lang}\n${body.replace(/```/g, 'ˋˋˋ')}\n\`\`\``;
const ext = (p: string) =>
    ({
        ts: 'typescript',
        tsx: 'tsx',
        js: 'javascript',
        md: 'markdown',
        json: 'json',
        csv: 'csv',
        py: 'python',
        sh: 'bash',
    })[p.split('.').pop() ?? ''] ?? '';

function Files(props: { root: string; onMention: (text: string) => void }) {
    const entries = signal<Entry[]>([]);
    const open = signal<Record<string, boolean>>({});
    const preview = signal<{ path: string; text: string } | null>(null);
    void listFiles(props.root).then((list) => entries.set(list));
    const visible = () =>
        entries().filter((e) => {
            const parts = e.path.replace(/\/$/, '').split('/');
            for (let i = 1; i < parts.length; i++)
                if (!open()[`${parts.slice(0, i).join('/')}/`]) return false;
            return true;
        });
    const show = (path: string) =>
        preview.set({
            path,
            text: new TextDecoder().decode(
                Paths.readBytes(`${props.root}/${path}`, 20000) ?? new Uint8Array(0),
            ),
        });
    return (
        <View style={{ flex: 1 }}>
            <Scroll style={{ flex: preview() ? 1 : 2 }}>
                <View style={{ padding: S.xs }}>
                    <Each of={visible()} key={(e: Entry) => e.path}>
                        {(e) => {
                            const depth = () => e().path.replace(/\/$/, '').split('/').length - 1;
                            const name = () => e().path.replace(/\/$/, '').split('/').pop()!;
                            return (
                                <View
                                    role="button"
                                    onPress={() =>
                                        e().dir
                                            ? open.set({ ...open(), [e().path]: !open()[e().path] })
                                            : show(e().path)
                                    }
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.xs + 2,
                                        height: z(24),
                                        paddingLeft: z(6 + depth() * 14),
                                        borderRadius: R.sm,
                                        backgroundColor:
                                            preview()?.path === e().path
                                                ? C().selected
                                                : 'transparent',
                                    }}
                                >
                                    <If when={e().dir} else={<View style={{ width: z(10) }} />}>
                                        <Icon
                                            name={open()[e().path] ? 'chevronDown' : 'chevronRight'}
                                            size={10}
                                            color={C().fg3}
                                        />
                                    </If>
                                    <Icon
                                        name={e().dir ? 'folder' : 'file'}
                                        size={13}
                                        color={e().dir ? SEDGE : C().fg3}
                                    />
                                    <Text
                                        style={{
                                            fontSize: T.ui,
                                            color: C().fg,
                                            numberOfLines: 1,
                                            textOverflow: 'ellipsis',
                                            flexShrink: 1,
                                        }}
                                    >
                                        {name()}
                                    </Text>
                                </View>
                            );
                        }}
                    </Each>
                </View>
            </Scroll>
            <If when={preview()}>
                <View style={{ flex: 1, borderTopWidth: 1, borderColor: C().border }}>
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.xs,
                            paddingHorizontal: S.sm,
                            height: z(30),
                        }}
                    >
                        <Text
                            style={{
                                flex: 1,
                                fontSize: T.meta,
                                fontFamily: 'monospace',
                                color: C().fg2,
                                numberOfLines: 1,
                                textOverflow: 'ellipsis',
                            }}
                        >
                            {preview()!.path}
                        </Text>
                        <View tooltip={tip('Mention it in your message')}>
                            <IconButton
                                name="plus"
                                label="Mention"
                                size={12}
                                onPress={() => props.onMention(mention(preview()!.path))}
                            />
                        </View>
                        <IconButton
                            name="x"
                            label="Close the preview"
                            size={12}
                            onPress={() => preview.set(null)}
                        />
                    </View>
                    <Scroll style={{ flex: 1 }}>
                        <View style={{ paddingHorizontal: S.sm, paddingBottom: S.sm }}>
                            <TextView
                                markdown={fence(ext(preview()!.path), preview()!.text)}
                                selectable
                            />
                        </View>
                    </Scroll>
                </View>
            </If>
        </View>
    );
}

type Status = { code: string; path: string };
function Changes(props: { root: string }) {
    const list = signal<Status[] | null>(null);
    const repo = signal(true);
    /** The file shown: git's patch, or a new file's text. */
    const diff = signal<{ path: string; patch?: string; added?: string } | null>(null);
    const load = () =>
        void sh(['git', '-C', props.root, 'status', '--porcelain=v1', '-uall'], props.root).then(
            (r) => {
                repo.set(r.code === 0);
                list.set(
                    r.stdout
                        .split('\n')
                        .filter(Boolean)
                        .map((l) => ({ code: l.slice(0, 2).trim() || 'M', path: l.slice(3) })),
                );
            },
        );
    load();
    const open = (s: Status) =>
        void sh(
            s.code === '??'
                ? ['head', '-c', '20000', s.path]
                : ['git', '-C', props.root, 'diff', 'HEAD', '--', s.path],
            props.root,
        ).then((r) =>
            diff.set(
                s.code === '??'
                    ? { path: s.path, added: r.stdout }
                    : { path: s.path, patch: r.stdout },
            ),
        );
    const WORD: Record<string, [string, string]> = {
        M: ['Changed', '#d29922'],
        A: ['Added', SEDGE],
        D: ['Deleted', DANGER],
        '??': ['New', SEDGE],
        R: ['Renamed', '#58a6ff'],
    };
    return (
        <View style={{ flex: 1 }}>
            <If when={!repo()}>
                <Text
                    style={{ fontSize: T.ui, color: C().fg3, padding: S.md }}
                >{`${projectName(props.root)} isn't a git repository, so there are no changes to show.`}</Text>
            </If>
            <If when={repo() && list()?.length === 0}>
                <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.md }}>
                    No changes since the last commit.
                </Text>
            </If>
            <Scroll style={{ flex: diff() ? 1 : 2 }}>
                <View style={{ padding: S.xs }}>
                    <Each of={list() ?? []} key={(s: Status) => s.path}>
                        {(s) => (
                            <View
                                role="button"
                                onPress={() => open(s())}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: S.sm,
                                    height: z(26),
                                    paddingHorizontal: S.sm,
                                    borderRadius: R.sm,
                                    backgroundColor:
                                        diff()?.path === s().path ? C().selected : 'transparent',
                                }}
                            >
                                <Icon name="file" size={13} color={C().fg3} />
                                <Text
                                    style={{
                                        flex: 1,
                                        fontSize: T.ui,
                                        color: C().fg,
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {s().path}
                                </Text>
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        color: (WORD[s().code] ?? WORD.M!)[1],
                                    }}
                                >
                                    {(WORD[s().code] ?? WORD.M!)[0]}
                                </Text>
                            </View>
                        )}
                    </Each>
                </View>
            </Scroll>
            <If when={diff()}>
                <View style={{ flex: 2, borderTopWidth: 1, borderColor: C().border }}>
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            paddingHorizontal: S.sm,
                            height: z(30),
                        }}
                    >
                        <Text
                            style={{
                                flex: 1,
                                fontSize: T.meta,
                                fontFamily: 'monospace',
                                color: C().fg2,
                            }}
                        >
                            {diff()!.path}
                        </Text>
                        <IconButton
                            name="x"
                            label="Close the diff"
                            size={12}
                            onPress={() => diff.set(null)}
                        />
                    </View>
                    <If
                        when={diff()!.patch || diff()!.added}
                        else={
                            <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.sm }}>
                                No change to its text.
                            </Text>
                        }
                    >
                        <DiffView
                            patch={diff()!.patch}
                            oldValue={diff()!.patch ? undefined : ''}
                            newValue={diff()!.added}
                            language={diff()!.path}
                            layout="unified"
                            softWrap
                            fontSize={z(11.5)}
                            lineHeight={z(18)}
                            accessibilityLabel={`Changes in ${diff()!.path}`}
                            style={{ flex: 1, backgroundColor: C().sunken }}
                        />
                    </If>
                </View>
            </If>
        </View>
    );
}

function Output() {
    const tools = () =>
        pi
            .items()
            .filter((i): i is Tool => i.kind === 'tool')
            .reverse();
    return (
        <Scroll style={{ flex: 1 }}>
            <View style={{ padding: S.sm, gap: S.sm }}>
                <If when={tools().length === 0}>
                    <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.xs }}>
                        What sedge's tools print in this chat shows here.
                    </Text>
                </If>
                <Each of={tools()} key={(t: Tool) => t.id}>
                    {(t) => (
                        <View style={{ gap: S.xs }}>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg2,
                                    numberOfLines: 1,
                                    textOverflow: 'ellipsis',
                                }}
                            >{`${t().name} ${t().args}`}</Text>
                            <TextView
                                markdown={fence('', t().output.slice(-4000) || '(nothing printed)')}
                                selectable
                            />
                        </View>
                    )}
                </Each>
            </View>
        </Scroll>
    );
}

const history = signal<Record<string, Array<{ cmd: string; out: string; code: number | null }>>>(
    {},
);
function Terminal(props: { root: string }) {
    const cmd = signal('');
    const lines = () => history()[props.root] ?? [];
    const run = (text: string) => {
        const c = text.trim();
        if (!c) return;
        cmd.set('');
        const at = lines().length;
        history.set({ ...history(), [props.root]: [...lines(), { cmd: c, out: '', code: null }] });
        void sh(
            config.os === 'windows' ? ['cmd', '/c', c] : ['/bin/sh', '-lc', c],
            props.root,
            120_000,
        ).then(
            (r) =>
                history.set({
                    ...history(),
                    [props.root]: lines().map((l, i) =>
                        i === at
                            ? { ...l, out: (r.stdout + r.stderr).slice(-20000), code: r.code ?? 0 }
                            : l,
                    ),
                }),
            (e) =>
                history.set({
                    ...history(),
                    [props.root]: lines().map((l, i) =>
                        i === at ? { ...l, out: String(e), code: 1 } : l,
                    ),
                }),
        );
    };
    return (
        <View style={{ flex: 1, backgroundColor: C().sunken }}>
            <Scroll style={{ flex: 1 }}>
                <View style={{ padding: S.sm, gap: S.sm }}>
                    <Text
                        style={{ fontSize: T.meta, color: C().fg3 }}
                    >{`Runs one command at a time in ${projectName(props.root)}.`}</Text>
                    <Each of={lines()}>
                        {(l) => (
                            <View style={{ gap: z(2) }}>
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        fontFamily: 'monospace',
                                        color: SEDGE,
                                    }}
                                >{`$ ${l().cmd}`}</Text>
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        fontFamily: 'monospace',
                                        color: l().code ? DANGER : C().fg,
                                        userSelect: 'text',
                                    }}
                                >
                                    {l().code === null ? '…' : l().out.trimEnd() || ' '}
                                </Text>
                            </View>
                        )}
                    </Each>
                </View>
            </Scroll>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.xs,
                    borderTopWidth: 1,
                    borderColor: C().border,
                    paddingHorizontal: S.sm,
                    height: z(34),
                }}
            >
                <Text style={{ fontSize: T.meta, fontFamily: 'monospace', color: SEDGE }}>$</Text>
                <Input
                    value={cmd()}
                    onChange={({ value }) => cmd.set(value)}
                    onSubmit={({ text }) => run(text)}
                    submitBehavior="submit"
                    placeholder="ls, git log, bun test…"
                    style={{
                        flex: 1,
                        fontSize: T.meta,
                        fontFamily: 'monospace',
                        padding: 0,
                        borderWidth: 0,
                        backgroundColor: 'transparent',
                        color: C().fg,
                        placeholderColor: C().fg3,
                    }}
                />
            </View>
        </View>
    );
}

export function SidePanel(props: { root: string; onMention: (text: string) => void }) {
    return (
        <View
            style={{
                width: z(340),
                borderLeftWidth: 1,
                borderColor: C().border,
                backgroundColor: C().bg,
            }}
        >
            <View
                desktop={{ windowDrag: true }}
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: z(2),
                    paddingHorizontal: S.sm,
                    height: BAR,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                }}
            >
                {TABS.map(([t, icon]) => (
                    <View
                        role="button"
                        onPress={() => panelTab.set(t)}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.xs,
                            paddingHorizontal: S.sm,
                            height: z(26),
                            borderRadius: R.sm,
                            backgroundColor: panelTab() === t ? C().selected : 'transparent',
                        }}
                    >
                        <Icon name={icon} size={12} color={panelTab() === t ? C().fg : C().fg3} />
                        <Text
                            style={{ fontSize: T.meta, color: panelTab() === t ? C().fg : C().fg2 }}
                        >
                            {t}
                        </Text>
                    </View>
                ))}
                <View style={{ flex: 1 }} />
                <IconButton
                    name="x"
                    label="Close the panel"
                    size={12}
                    onPress={() => panelOpen.set(false)}
                />
            </View>
            {() => {
                switch (panelTab()) {
                    case 'Files':
                        return <Files root={props.root} onMention={props.onMention} />;
                    case 'Changes':
                        return <Changes root={props.root} />;
                    case 'Output':
                        return <Output />;
                    case 'Terminal':
                        return <Terminal root={props.root} />;
                }
            }}
        </View>
    );
}
