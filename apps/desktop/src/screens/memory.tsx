// Each agent's memory: Markdown files with MEMORY.md as the index loaded into every run. List,
// open, edit, save (Cmd+S), new, rename, delete, all through `memory-store.ts`: the daemon's memory
// RPCs when it has them, else a direct-file stand-in with the same five operations.
import { PickerButton } from '../picker-button';
import { effect, Scroll, type Signal, signal, Text, View } from 'nsh';
import { bindKeys } from '../keys';
import { AlertDialog, Editor, type EditorRef, type EditorSearchResult, Input } from 'nsh/base';
import { INDEX, memoryStore, type MemoryFile } from '../memory-store';
import { Keys } from '../rewind';
import { agents } from '../store';
import { C, R, S, T, z } from '../theme';
import { Button, Header, IconButton, Muted } from '../ui';

const ask = (title: string, defaultValue: string, ok: string) =>
    AlertDialog.show({
        title,
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'ok', label: ok, role: 'default' },
        ],
        input: { defaultValue, required: true, selectTextOnFocus: true },
    }).then((r) => (r.action === 'ok' ? (r.value ?? '').trim() : null));

/** Find and replace in the open file: ⌘F (Ctrl+F) opens it, Esc closes it. */
function Find(props: {
    shown: Signal<boolean>;
    query: Signal<string>;
    replacement: Signal<string>;
    result: () => EditorSearchResult;
    editor: () => EditorRef | undefined;
}) {
    const field = () => ({
        flex: 1,
        height: z(28),
        fontSize: T.ui,
        paddingHorizontal: S.sm,
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        backgroundColor: C().sunken,
        color: C().fg,
        placeholderColor: C().fg3,
    });
    const none = () => props.result().count === 0;
    const count = () => {
        const { count, current, error } = props.result();
        if (!props.query()) return '';
        if (error) return error;
        return current == null ? `${count} found` : `${current + 1} of ${count}`;
    };
    return (
        <If when={props.shown()}>
            <Keys bindings={{ escape: () => props.shown.set(false) }} />
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    paddingHorizontal: S.md,
                    paddingVertical: S.sm,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                }}
            >
                <Input
                    autoFocus
                    value={props.query()}
                    onChange={({ value }) => props.query.set(value)}
                    onSubmit={() => props.editor()?.run('findNext')}
                    submitBehavior="submit"
                    placeholder="Find"
                    accessibilityLabel="Find"
                    style={field()}
                />
                <Text style={{ minWidth: z(56), fontSize: T.meta, color: C().fg3 }}>{count()}</Text>
                <Button
                    label="Previous"
                    disabled={none()}
                    onPress={() => props.editor()?.run('findPrevious')}
                />
                <Button
                    label="Next"
                    disabled={none()}
                    onPress={() => props.editor()?.run('findNext')}
                />
                <Input
                    value={props.replacement()}
                    onChange={({ value }) => props.replacement.set(value)}
                    placeholder="Replace with"
                    accessibilityLabel="Replace with"
                    style={field()}
                />
                <Button
                    label="Replace"
                    disabled={none()}
                    onPress={() => props.editor()?.replace(props.replacement())}
                />
                <Button
                    label="Replace all"
                    disabled={none()}
                    onPress={() => void props.editor()?.replaceAll(props.replacement())}
                />
                <IconButton name="x" label="Close find" onPress={() => props.shown.set(false)} />
            </View>
        </If>
    );
}

/** Whose memory the page shows: kept here so an agent's menu can open it at theirs. */
export const memoryAgent = signal('main');

export function Memory() {
    const agent = memoryAgent;
    const files = signal<MemoryFile[]>([]);
    const open = signal<string | null>(null);
    const body = signal('');
    const saved = signal('');
    const status = signal('');
    const dirty = () => body() !== saved();

    const run = async (what: () => Promise<void>) => {
        try {
            await what();
        } catch (e) {
            status.set(String(e));
        }
    };
    const show = (path: string) =>
        run(async () => {
            const { store } = await memoryStore();
            const text = await store.read(agent(), path);
            open.set(path);
            body.set(text);
            saved.set(text);
        });
    const load = (select?: string) =>
        run(async () => {
            const { store, viaDaemon } = await memoryStore();
            if (!viaDaemon)
                console.warn(
                    'memory: the daemon has no memory RPCs; editing the files directly (stand-in)',
                );
            const list = await store.files(agent());
            files.set(list);
            const paths = list.map((f) => f.path);
            const next = select ?? (open() && paths.includes(open()!) ? open()! : paths[0]);
            if (next) await show(next);
            else {
                open.set(null);
                body.set('');
                saved.set('');
            }
        });
    const save = () =>
        run(async () => {
            if (!open() || !dirty()) return;
            const { store } = await memoryStore();
            await store.write(agent(), open()!, body());
            saved.set(body());
            status.set(`saved ${open()}`);
        });
    const create = () =>
        run(async () => {
            const name = await ask('New note', 'notes.md', 'Create');
            if (!name) return;
            const path = name.endsWith('.md') ? name : `${name}.md`;
            if (files().some((f) => f.path === path)) return status.set(`${path} exists`);
            const { store } = await memoryStore();
            await store.write(agent(), path, `# ${path.replace(/\.md$/, '')}\n\n`);
            status.set(`created ${path}; ${INDEX} links it`);
            await load(path);
        });
    const rename = () =>
        run(async () => {
            const from = open();
            if (!from || from === INDEX) return;
            const to = await ask(`Rename ${from}`, from, 'Rename');
            if (!to || to === from) return;
            const { store } = await memoryStore();
            await store.rename(agent(), from, to);
            status.set(`renamed to ${to}`);
            await load(to);
        });
    const remove = () =>
        run(async () => {
            const path = open();
            if (!path || path === INDEX) return;
            const { action } = await AlertDialog.show({
                title: `Delete ${path}?`,
                description: `It goes from ${agent()}'s memory, and its line from ${INDEX}. This can't be undone.`,
                actions: [
                    { id: 'cancel', label: 'Cancel', role: 'cancel' },
                    { id: 'delete', label: 'Delete', role: 'destructive' },
                ],
            });
            if (action !== 'delete') return;
            const { store } = await memoryStore();
            await store.remove(agent(), path);
            status.set(`deleted ${path}`);
            open.set(null);
            await load();
        });

    let editor: EditorRef | undefined;
    const finding = signal(false);
    const query = signal('');
    const replacement = signal('');
    const result = signal<EditorSearchResult>({ count: 0 });
    bindKeys(
        { 'mod+s': () => void save(), 'mod+f': () => open() && finding.set(true) },
        { when: 'always' },
    );
    effect(() => {
        agent();
        open.set(null);
        void load();
    });

    return (
        <View style={{ flex: 1, flexDirection: 'row' }}>
            <View class="border-border" style={{ width: 250, borderRightWidth: 1 }}>
                <Header title="Memory" />
                <View style={{ padding: 8, gap: 6 }}>
                    <PickerButton
                        title="Whose memory"
                        options={() =>
                            agents().map((a) => ({
                                value: a.name,
                                label: a.name === 'main' ? 'sedge' : a.name,
                                detail: a.purpose,
                            }))
                        }
                        value={agent()}
                        onPick={(name) => agent.set(name)}
                    />
                    <Button label="New note…" onPress={() => void create()} />
                    <Scroll style={{ maxHeight: 600 }}>
                        <View style={{ gap: 2 }}>
                            <Each of={files()} key={(f: MemoryFile) => f.path}>
                                {(file) => (
                                    <View
                                        role="button"
                                        onPress={() => void show(file().path)}
                                        style={{
                                            paddingHorizontal: 8,
                                            paddingVertical: 5,
                                            borderRadius: R.sm,
                                            backgroundColor:
                                                open() === file().path
                                                    ? 'rgba(127,127,127,0.25)'
                                                    : 'transparent',
                                        }}
                                    >
                                        <Text
                                            class="text-foreground"
                                            style={{
                                                fontSize: 12,
                                                fontWeight: file().path === INDEX ? '600' : '400',
                                            }}
                                        >
                                            {file().path === INDEX
                                                ? `${INDEX} (index)`
                                                : file().path}
                                        </Text>
                                    </View>
                                )}
                            </Each>
                        </View>
                    </Scroll>
                    <Muted>
                        {agent() === 'main'
                            ? '~/.sedge/memory'
                            : `~/.sedge/memory/agents/${agent()}`}
                    </Muted>
                </View>
            </View>
            <View style={{ flex: 1 }}>
                <Header
                    title={open() ? `${open()}${dirty() ? ' ●' : ''}` : 'No file'}
                    subtitle={status()}
                >
                    <Button
                        label="Save"
                        tone="primary"
                        disabled={!dirty()}
                        onPress={() => void save()}
                    />
                    <Button
                        label="Rename…"
                        disabled={!open() || open() === INDEX}
                        onPress={() => void rename()}
                    />
                    <Button
                        label="Delete…"
                        tone="danger"
                        disabled={!open() || open() === INDEX}
                        onPress={() => void remove()}
                    />
                </Header>
                <If when={open()}>
                    <Find
                        shown={finding}
                        result={result}
                        query={query}
                        replacement={replacement}
                        editor={() => editor}
                    />
                    <Editor
                        ref={(r) => (editor = r)}
                        value={body()}
                        onChange={({ value }) => body.set(value)}
                        language="markdown"
                        softWrap
                        lineNumbers={false}
                        // Prose: no guides, and an apostrophe doesn't bring a second one.
                        indentGuides={false}
                        autoClose={false}
                        search={finding() && query() ? { query: query() } : null}
                        onSearchChange={(e) => result.set(e.result)}
                        accessibilityLabel={`${open()}, a memory file`}
                        fontSize={z(13)}
                        lineHeight={z(20)}
                        style={{ flex: 1, padding: S.md }}
                    />
                </If>
            </View>
        </View>
    );
}
