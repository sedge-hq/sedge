// Each agent's memory: Markdown files with MEMORY.md as the index loaded into every run. List,
// open, edit, save (Cmd+S), new, rename, delete, all through `memory-store.ts`: the daemon's memory
// RPCs when it has them, else a direct-file stand-in with the same five operations.
import { effect, Scroll, signal, Text, View } from 'nsh';
import { bindKeys } from '../keys';
import { AlertDialog, Input } from 'nsh/base';
import { INDEX, memoryStore, type MemoryFile } from '../memory-store';
import { agents } from '../store';
import { Button, Header, Muted, SEDGE } from '../ui';

const ask = (title: string, defaultValue: string, ok: string) =>
    AlertDialog.show({
        title,
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'ok', label: ok, role: 'default' },
        ],
        input: { defaultValue, required: true, selectTextOnFocus: true },
    }).then((r) => (r.action === 'ok' ? (r.value ?? '').trim() : null));

export function Memory() {
    const agent = signal('main');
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

    bindKeys({ 'mod+s': () => void save() }, { when: 'always' });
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
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <Each of={agents().map((a) => a.name)}>
                            {(name) => (
                                <Button
                                    label={name()}
                                    tone={agent() === name() ? 'primary' : 'plain'}
                                    onPress={() => agent.set(name())}
                                />
                            )}
                        </Each>
                    </View>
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
                                            borderRadius: 6,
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
                    <Input
                        multiline
                        value={body()}
                        onChange={({ value }) => body.set(value)}
                        autoCorrect={false}
                        class="text-foreground"
                        style={{
                            flex: 1,
                            fontSize: 13,
                            lineHeight: 20,
                            fontFamily: 'monospace',
                            padding: 16,
                            borderWidth: 0,
                            backgroundColor: 'transparent',
                            caretColor: SEDGE,
                        }}
                    />
                </If>
            </View>
        </View>
    );
}
