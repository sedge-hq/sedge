// Connectors › Skills: the skills in pi's skills folder (Skills), skills.sh to search
// (SearchSkills), and installing from it or from GitHub (PreviewSkills, then InstallSkills, after
// you've read each SKILL.md), removing (RemoveSkill) and updating (UpdateSkills). The daemon does
// the work without node, npm or git (core's skills.ts); every chat and run reads the folder afresh.
import { cleanup, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Working } from '../sprout';
import { Icon } from '../glyphs';
import { Popup } from '../popup';
import { daemon, failure } from '../store';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Button, Muted } from '../ui';

type Installed = { name: string; description: string; source?: string; installedAt?: number };
type Hit = { id: string; source: string; skill: string; name: string; installs: number };
type Preview = {
    name: string;
    description: string;
    folder: string;
    files: string[];
    text: string;
    installed: boolean;
};

const installed = signal<Installed[] | null>(null);
const query = signal('');
const hits = signal<Hit[]>([]);
const searching = signal(false);
const problem = signal('');
const note = signal('');
/** The source being looked at before it's installed, and what it offers. */
const previewing = signal<{ source: string; skills: Preview[] | null; error?: string } | null>(
    null,
);
const busy = signal(false);

export async function loadSkills() {
    try {
        installed.set(await daemon.call<Installed[]>('Skills'));
    } catch (e) {
        problem.set(failure(e));
        installed.set([]);
    }
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Searches as you type, a moment after you stop; a pasted owner/repo or URL opens it at once. */
export function search(text: string) {
    query.set(text);
    clearTimeout(timer);
    const t = text.trim();
    if (
        /^(https?:\/\/github\.com\/|[\w.-]+\/[\w.-]+(\/[\w.-]+)?(@\S+)?$)/.test(t) &&
        t.includes('/')
    )
        return void preview(t);
    if (t.length < 2) return hits.set([]);
    timer = setTimeout(() => void lookUp(t), 300);
}

async function lookUp(words: string) {
    searching.set(true);
    try {
        hits.set(await daemon.call<Hit[]>('SearchSkills', { query: words }));
        problem.set('');
    } catch (e) {
        problem.set(failure(e));
    } finally {
        searching.set(false);
    }
}

/** Closes the install preview (the dev build's screenshots). */
export const closePreview = () => previewing.set(null);

export async function preview(source: string) {
    previewing.set({ source, skills: null });
    try {
        previewing.set({
            source,
            skills: await daemon.call<Preview[]>('PreviewSkills', { source }),
        });
    } catch (e) {
        previewing.set({ source, skills: [], error: failure(e) });
    }
}

async function install(source: string, names: string[]) {
    busy.set(true);
    try {
        const done = await daemon.call<string[]>('InstallSkills', { source, skills: names });
        note.set(`Installed ${done.join(', ')}: new chats and the daemon's next runs have it.`);
        previewing.set(null);
        await loadSkills();
    } catch (e) {
        previewing.set({ ...previewing()!, error: failure(e) });
    } finally {
        busy.set(false);
    }
}

async function remove(name: string) {
    try {
        await daemon.call('RemoveSkill', { name });
        note.set(`Removed ${name}.`);
        await loadSkills();
    } catch (e) {
        problem.set(failure(e));
    }
}

async function update() {
    busy.set(true);
    try {
        const done = await daemon.call<string[]>('UpdateSkills', {});
        note.set(done.length ? `Updated ${done.join(', ')}.` : 'Every skill is up to date.');
        await loadSkills();
    } catch (e) {
        problem.set(failure(e));
    } finally {
        busy.set(false);
    }
}

const card = () =>
    ({
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.md,
        backgroundColor: C().raised,
    }) as const;

function Row(props: { title: string; meta: string; line: string; right: any; first: boolean }) {
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                padding: S.md,
                borderTopWidth: props.first ? 0 : 1,
                borderColor: C().border,
            }}
        >
            <Icon name="file" size={15} />
            <View style={{ flex: 1, gap: z(2), minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: S.sm }}>
                    <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                        {props.title}
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.meta}</Text>
                </View>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        numberOfLines: 2,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {props.line}
                </Text>
            </View>
            {props.right}
        </View>
    );
}

/** What a source offers: each skill's SKILL.md, to read before installing. */
function PreviewSheet() {
    const p = () => previewing()!;
    const skills = () => p().skills ?? [];
    return (
        <Popup
            label={`Skills from ${p().source}`}
            onClose={() => previewing.set(null)}
            width={640}
            top={70}
            backdropCloses={false}
            style={{ padding: S.xl, gap: S.md }}
        >
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                {p().source}
            </Text>
            <Muted>
                A skill is instructions the agent follows when a task calls for it; its files can
                include scripts it may run. Read it before you install it.
            </Muted>
            <If when={p().skills === null}>
                <Muted>Getting it from GitHub…</Muted>
            </If>
            <If when={p().error}>
                <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                    {p().error!}
                </Text>
            </If>
            <Scroll style={{ maxHeight: z(420) }}>
                <View style={{ gap: S.md }}>
                    <Each of={skills()} key={(s: Preview) => s.name}>
                        {(s) => (
                            <View style={{ ...card(), padding: S.md, gap: S.sm }}>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'baseline',
                                        gap: S.sm,
                                    }}
                                >
                                    <Text
                                        style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}
                                    >
                                        {s().name}
                                    </Text>
                                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                        {`${s().files.length} file${s().files.length === 1 ? '' : 's'}${s().installed ? ' · installed: this replaces it' : ''}`}
                                    </Text>
                                </View>
                                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                    {s().description}
                                </Text>
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        fontFamily: 'monospace',
                                        color: C().fg2,
                                        userSelect: 'text',
                                        backgroundColor: C().sunken,
                                        padding: S.sm,
                                        borderRadius: R.sm,
                                    }}
                                >
                                    {s().text.slice(0, 6000)}
                                </Text>
                            </View>
                        )}
                    </Each>
                </View>
            </Scroll>
            <View style={{ flexDirection: 'row', gap: S.sm, justifyContent: 'flex-end' }}>
                <If when={busy()}>
                    <Working label="Installing…" />
                </If>
                <Button label="Cancel" onPress={() => previewing.set(null)} />
                <Button
                    label={
                        busy()
                            ? 'Installing…'
                            : skills().length > 1
                              ? `Install all ${skills().length}`
                              : 'Install'
                    }
                    tone="primary"
                    disabled={busy() || skills().length === 0}
                    onPress={() =>
                        void install(
                            p().source,
                            skills().map((s) => s.name),
                        )
                    }
                />
            </View>
        </Popup>
    );
}

export function Skills() {
    void loadSkills();
    cleanup(() => clearTimeout(timer));
    return (
        <View style={{ gap: S.xl }}>
            <View style={{ gap: S.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <Text style={{ flex: 1, fontSize: T.ui, fontWeight: '600', color: C().fg2 }}>
                        Installed
                    </Text>
                    <If when={installed()?.some((s) => s.source)}>
                        <Button
                            label={busy() ? 'Updating…' : 'Update all'}
                            disabled={busy()}
                            onPress={() => void update()}
                        />
                    </If>
                </View>
                <If when={installed() === null}>
                    <Muted>Looking…</Muted>
                </If>
                <If when={installed()?.length === 0}>
                    <View style={{ ...card(), padding: S.lg }}>
                        <Text style={{ fontSize: T.ui, color: C().fg }}>No skills yet.</Text>
                        <Muted>Find one below, or paste a GitHub repository (owner/repo).</Muted>
                    </View>
                </If>
                <If when={installed()?.length}>
                    <View style={card()}>
                        <Each of={installed() ?? []} key={(s: Installed) => s.name}>
                            {(s, i) => (
                                <Row
                                    first={i() === 0}
                                    title={s().name}
                                    meta={s().source ? `from ${s().source}` : 'yours'}
                                    line={s().description}
                                    right={
                                        <Button
                                            label="Remove"
                                            tone="danger"
                                            onPress={() => void remove(s().name)}
                                        />
                                    }
                                />
                            )}
                        </Each>
                    </View>
                </If>
                <If when={note()}>
                    <Text style={{ fontSize: T.meta, color: SEDGE }}>{note()}</Text>
                </If>
            </View>
            <View style={{ gap: S.sm }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg2 }}>Find more</Text>
                <Input
                    value={query()}
                    placeholder="Search skills.sh, or paste owner/repo or a GitHub link"
                    onChange={({ value }) => search(value)}
                    style={{
                        fontSize: T.ui,
                        paddingHorizontal: S.md,
                        paddingVertical: S.sm,
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.sm,
                        color: C().fg,
                        backgroundColor: C().sunken,
                        placeholderColor: C().fg3,
                    }}
                />
                <If when={searching()}>
                    <Working label="Searching skills…" />
                </If>
                <If when={problem()}>
                    <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                        {problem()}
                    </Text>
                </If>
                <If when={hits().length}>
                    <View style={card()}>
                        <Each of={hits().slice(0, 30)} key={(h: Hit) => h.id}>
                            {(h, i) => (
                                <Row
                                    first={i() === 0}
                                    title={h().name}
                                    meta={`${h().source} · ${h().installs.toLocaleString()} installs`}
                                    line={h().id}
                                    right={
                                        installed()?.some((s) => s.name === h().name) ? (
                                            <Muted>Installed</Muted>
                                        ) : (
                                            <Button
                                                label="Install"
                                                onPress={() => void preview(h().id)}
                                            />
                                        )
                                    }
                                />
                            )}
                        </Each>
                    </View>
                </If>
                <Muted>
                    Skills come from their authors' GitHub repositories, under their own licenses;
                    skills.sh lists them. sedge installs them itself: no node, npm or git needed.
                </Muted>
            </View>
            <If when={previewing()}>
                <PreviewSheet />
            </If>
        </View>
    );
}
