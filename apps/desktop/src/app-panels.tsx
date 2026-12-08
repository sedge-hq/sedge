// What sits on an app's bar besides Ask sedge: when it was last updated, its Sources (each with
// what it is, how it stays current, when it last did and what it holds), its History (every
// version sedge saved, and going back to one), and Export (its records, or a copy of the page).
import fs from 'fs/promises';
import { effect, Scroll, signal, Text, View } from 'nsh';
import { AlertDialog } from 'nsh/base';
import { Paths } from 'sedge-native';
import { ago, describeSource, lastUpdate, pageCopy, recordsCsv, when } from './app-export';
import { appOf, loadApps, type AppSnapshot } from './apps';
import { showToast } from './chatmeta';
import { Icon } from './glyphs';
import { daemon, failure } from './store';
import { C, R, S, T } from './theme';
import { WARN } from './tokens';
import { Button, IconButton, Muted, tip } from './ui';

/** Each open app's latest records and sources, as its page last had them (app-view.tsx). */
export const snapshots = signal<Record<string, AppSnapshot>>({});

/** The panel open beside an app's page, besides Ask sedge. */
export const appPanel = signal<'sources' | 'history' | null>(null);

/** "Updated 3 min. ago", kept current while the app is open. */
export function Updated(props: { name: string }) {
    const tick = signal(0);
    effect(() => {
        const timer = setInterval(() => tick.set(tick() + 1), 30_000);
        return () => clearInterval(timer);
    });
    const at = () => (tick(), lastUpdate(snapshots()[props.name]));
    return (
        <Text style={{ fontSize: T.ui, color: C().fg3, numberOfLines: 1 }}>
            {at() ? `Updated ${ago(at()!)}` : ''}
        </Text>
    );
}

// ── Sources ────────────────────────────────────────────────────────────────────────────────────

/** A value, short enough for a panel: JSON, its first lines. */
const preview = (value: unknown, lines = 14) => {
    const text = typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '');
    const all = text.split('\n');
    return all.length > lines ? `${all.slice(0, lines).join('\n')}\n…` : text;
};

function PanelHead(props: { title: string; info?: string }) {
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs,
                height: 44,
                paddingLeft: S.lg,
                paddingRight: S.sm,
                borderBottomWidth: 1,
                borderColor: C().border,
                flexShrink: 0,
            }}
        >
            <Text style={{ flex: 1, fontSize: T.body, fontWeight: '600', color: C().fg }}>
                {props.title}
            </Text>
            <View tooltip={tip('Close')}>
                <IconButton name="x" label="Close" onPress={() => appPanel.set(null)} />
            </View>
        </View>
    );
}

function SourceRow(props: {
    title: string;
    what: string;
    how: string;
    at?: number;
    error?: string;
    value: unknown;
    onRefresh?: () => void;
}) {
    const open = signal(false);
    return (
        <View
            style={{
                gap: S.xs,
                paddingVertical: S.md,
                borderBottomWidth: 1,
                borderColor: C().border,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}>
                        {props.title}
                    </Text>
                    <Text style={{ fontSize: T.ui, color: C().fg2 }}>{props.what}</Text>
                </View>
                {props.onRefresh ? (
                    <View tooltip={tip('Ask it now')}>
                        <IconButton
                            name="retry"
                            label={`Refresh ${props.title}`}
                            onPress={props.onRefresh}
                        />
                    </View>
                ) : null}
            </View>
            <Text style={{ fontSize: T.meta, color: props.error ? WARN : C().fg3 }}>
                {props.error
                    ? `Couldn't update ${props.at ? ago(props.at) : ''}: ${props.error}`
                    : `${props.how}${props.at ? ` · updated ${ago(props.at)}` : ''}`}
            </Text>
            <Button
                label={open() ? 'Hide what it holds' : 'Show what it holds'}
                icon={open() ? 'chevronDown' : 'chevronRight'}
                onPress={() => open.set(!open())}
            />
            {open() ? (
                <View
                    style={{
                        padding: S.sm,
                        borderRadius: R.sm,
                        backgroundColor: C().sunken,
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Text
                        style={{
                            fontFamily: 'monospace',
                            fontSize: T.meta,
                            color: C().fg2,
                            userSelect: 'text',
                        }}
                    >
                        {props.value === undefined ? 'Nothing yet.' : preview(props.value)}
                    </Text>
                </View>
            ) : null}
        </View>
    );
}

/** Where the app's data comes from, how each part stays current, and what it holds now. */
export function SourcesPanel(props: { name: string }) {
    const app = () => appOf(props.name);
    const snap = () => snapshots()[props.name];
    const refresh = (id: string) =>
        void daemon
            .call('AppCall', { app: props.name, method: 'refresh', args: { id } })
            .catch((e) => showToast(failure(e)));
    const records = () => snap()?.records ?? [];
    return (
        <View style={{ flex: 1 }}>
            <PanelHead title="Sources" />
            <Scroll style={{ flex: 1 }}>
                <View style={{ paddingHorizontal: S.lg, paddingBottom: S.lg }}>
                    <SourceRow
                        title="Records"
                        what={`${records().length} kept by the app; you, sedge and workflows add and change them`}
                        how="Live: whenever one changes"
                        at={
                            records().length
                                ? Math.max(...records().map((r) => r.updatedAt))
                                : undefined
                        }
                        value={records()
                            .slice(-20)
                            .map((r) => ({ id: r.id, ...r.data }))}
                    />
                    {(app()?.entry.sources ?? []).map((source) => {
                        const { what, how } = describeSource(source);
                        const state = () => snap()?.sources[source.id];
                        return (
                            <SourceRow
                                title={source.id}
                                what={what}
                                how={how}
                                at={state()?.at}
                                error={state()?.error}
                                value={state()?.value}
                                onRefresh={
                                    source.kind === 'mcp' ? () => refresh(source.id) : undefined
                                }
                            />
                        );
                    })}
                    <View style={{ paddingTop: S.md }}>
                        <Muted>
                            To read something else, or refresh on another schedule or when a signal
                            fires, ask sedge.
                        </Muted>
                    </View>
                </View>
            </Scroll>
        </View>
    );
}

// ── History ────────────────────────────────────────────────────────────────────────────────────

type Version = { at: number; by: string; note: string; title: string; kind: 'files' | 'page' };

/** Every version of the app sedge saved, newest first, and going back to one. */
export function HistoryPanel(props: { name: string }) {
    const versions = signal<Version[] | null>(null);
    const problem = signal('');
    // Its argument only says when to read them again.
    const load = (_saved?: number) =>
        daemon.call<Version[]>('AppVersions', { name: props.name }).then(
            (list) => versions.set(list),
            (e) => problem.set(failure(e)),
        );
    effect(() => {
        // Again whenever the app is saved (its page's time changes).
        void load(snapshots()[props.name]?.page);
    });
    const goBack = async (version: Version) => {
        const { action } = await AlertDialog.show({
            title: `Go back to the version of ${when(version.at)}?`,
            description:
                'The app becomes what it was then. Its records stay as they are, and what it is now stays in its history.',
            actions: [
                { id: 'cancel', label: 'Cancel', role: 'cancel' },
                { id: 'revert', label: 'Go back' },
            ],
        });
        if (action !== 'revert') return;
        try {
            await daemon.call('RevertApp', { name: props.name, at: version.at });
            await loadApps();
            await load();
            showToast(`Went back to the version of ${when(version.at)}.`);
        } catch (e) {
            showToast(failure(e));
        }
    };
    return (
        <View style={{ flex: 1 }}>
            <PanelHead title="History" />
            <Scroll style={{ flex: 1 }}>
                <View style={{ paddingHorizontal: S.lg, paddingBottom: S.lg }}>
                    {problem() ? <Muted>{problem()}</Muted> : null}
                    {versions()?.length === 0 ? (
                        <View style={{ paddingTop: S.md }}>
                            <Muted>
                                No versions yet: each time sedge saves the app from now on, it's
                                kept here.
                            </Muted>
                        </View>
                    ) : null}
                    {(versions() ?? []).map((version, i) => (
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: S.sm,
                                paddingVertical: S.md,
                                borderBottomWidth: 1,
                                borderColor: C().border,
                            }}
                        >
                            <View style={{ flex: 1, gap: 2 }}>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                    }}
                                >
                                    <Text
                                        style={{
                                            fontSize: T.body,
                                            fontWeight: '600',
                                            color: C().fg,
                                        }}
                                    >
                                        {when(version.at)}
                                    </Text>
                                    {i === 0 ? (
                                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                            Current
                                        </Text>
                                    ) : null}
                                </View>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.xs,
                                    }}
                                >
                                    <Icon
                                        name={version.by === 'you' ? 'agent' : 'sparkle'}
                                        size={12}
                                        color={C().fg3}
                                    />
                                    <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                                        {`${version.by === 'you' ? 'You' : version.by}: ${version.note}`}
                                    </Text>
                                </View>
                            </View>
                            {i > 0 ? (
                                <Button label="Go back" onPress={() => void goBack(version)} />
                            ) : null}
                        </View>
                    ))}
                </View>
            </Scroll>
        </View>
    );
}

// ── Export ─────────────────────────────────────────────────────────────────────────────────────

const downloads = () => `${Paths.home() ?? ''}/Downloads`;

/** A file name in Downloads that isn't taken: `name.csv`, `name 2.csv`, … */
const freePath = async (base: string, extension: string) => {
    for (let n = 1; ; n++) {
        const path = `${downloads()}/${base}${n > 1 ? ` ${n}` : ''}.${extension}`;
        const taken = await fs.stat(path).then(
            () => true,
            () => false,
        );
        if (!taken) return path;
    }
};

/** Writes an export to Downloads and says where. */
export async function exportApp(name: string, as: 'csv' | 'json' | 'page') {
    const title = appOf(name)?.entry.title ?? name;
    const snapshot = snapshots()[name];
    try {
        if (!snapshot) throw new Error('open it first, so its records are loaded');
        const path = await freePath(
            title.replace(/[\\/:*?"<>|]/g, '-'),
            as === 'page' ? 'html' : as,
        );
        if (as === 'csv') await fs.writeFile(path, recordsCsv(snapshot.records));
        else if (as === 'json')
            await fs.writeFile(
                path,
                JSON.stringify(
                    snapshot.records.map((r) => ({
                        id: r.id,
                        ...r.data,
                        createdAt: r.createdAt,
                        updatedAt: r.updatedAt,
                    })),
                    null,
                    2,
                ),
            );
        else {
            const read = await daemon.call<{ html: string }>('App', { name });
            await fs.writeFile(path, pageCopy(name, title, read.html, snapshot));
        }
        showToast(`Saved ${path}.`);
    } catch (e) {
        showToast(`Couldn't export ${title}: ${failure(e)}`);
    }
}
