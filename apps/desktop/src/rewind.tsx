// Rewind: go back to just before one of your messages; its text comes back into the composer to
// edit and send again. pi's RPC can't move a session's leaf in place (the TUI's /tree uses
// AgentSession.navigateTree, which RPC mode doesn't expose), so a rewind forks before the message:
// the new chat holds what came before, and the original, with everything after, stays in the
// sidebar as the chat this one branched from. In a project, the files can go back too, from the
// snapshot taken before that message (snapshots.ts).
import { Scroll, signal, Text, View } from 'nsh';
import { bindKeys } from './keys';
import { relative } from './chats';
import { Icon } from './glyphs';
import type { Item } from './pi';
import { project, projectName } from './projects';
import {
    carryOver,
    changesSince,
    restoreFiles,
    skipped,
    snapshotFor,
    type Change,
} from './snapshots';
import { pi } from './store';
import { C, R, S, SEDGE, T, z } from './theme';
import { Button } from './ui';

type User = Extract<Item, { kind: 'user' }>;
/** The picker of your earlier messages (Esc Esc on an empty composer). */
export const rewindPicker = signal(false);
/** The confirmation, once a message is chosen. */
const confirm = signal<{
    item: User;
    n: number;
    commit: string | null;
    changes: Change[] | null;
} | null>(null);
const working = signal(false);

export const userMessages = () => pi.items().filter((i): i is User => i.kind === 'user');

/** Starts a rewind to `item`: in a project with a snapshot, asks about the files first. */
export async function rewindTo(item: User, setDraft: (text: string) => void) {
    rewindPicker.set(false);
    const n = userMessages().findIndex((u) => u.id === item.id);
    const folder = project();
    const commit = folder ? await snapshotFor(pi.sessionFile(), n) : null;
    confirm.set({ item, n, commit, changes: null });
    pendingDraft = setDraft;
    if (folder && commit)
        confirm.set({ item, n, commit, changes: await changesSince(folder, commit) });
}
let pendingDraft: (text: string) => void = () => undefined;

async function run(withFiles: boolean) {
    const c = confirm();
    if (!c?.item.entryId) return;
    working.set(true);
    try {
        if (withFiles && c.commit && project()) await restoreFiles(project()!, c.commit);
        const from = pi.sessionFile();
        const text = await pi.forkAt(c.item.entryId);
        await pi.refreshSession();
        if (from && pi.sessionFile()) await carryOver(from, pi.sessionFile()!, c.n - 1);
        pendingDraft(text || c.item.text);
        confirm.set(null);
    } catch (e) {
        pi.fail('rewind', e);
        confirm.set(null);
    } finally {
        working.set(false);
    }
}

/** DEV: answers the open confirmation, for the dev command file. */
export function answerRewind(choice: 'files' | 'chat' | 'cancel') {
    if (choice === 'cancel') return confirm.set(null);
    void run(choice === 'files');
}

const VERB: Record<Change['status'], string> = {
    added: 'comes back',
    changed: 'goes back',
    deleted: 'is removed',
};

/** Keys bound while it is mounted (an open popover's arrows and Return). */
export function Keys(props: { bindings: Record<string, () => unknown> }) {
    bindKeys(
        Object.fromEntries(Object.entries(props.bindings).map(([k, f]) => [k, () => void f()])),
        { when: 'always' },
    );
    return null;
}

function Scrim(props: { onClose: () => void; children: any; width: number }) {
    bindKeys({ escape: props.onClose }, { when: 'always' });
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                paddingTop: z(90),
                backgroundColor: 'rgba(0,0,0,0.28)',
            }}
            onPress={props.onClose}
        >
            <View
                onPress={() => {}}
                style={{
                    width: z(props.width),
                    maxHeight: z(520),
                    borderRadius: z(12),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    padding: S.md,
                    gap: S.sm,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                }}
            >
                {props.children}
            </View>
        </View>
    );
}

export function RewindSheets(props: { setDraft: (text: string) => void }) {
    const list = () => [...userMessages()].reverse();
    const index = signal(0);
    return (
        <>
            <If when={rewindPicker()}>
                <Scrim onClose={() => rewindPicker.set(false)} width={520}>
                    <Keys
                        bindings={{
                            up: () => index.set(Math.max(0, index() - 1)),
                            down: () => index.set(Math.min(list().length - 1, index() + 1)),
                            enter: () =>
                                list()[index()] && void rewindTo(list()[index()]!, props.setDraft),
                        }}
                    />
                    <Text
                        style={{
                            fontSize: T.ui,
                            fontWeight: '600',
                            color: C().fg,
                            paddingHorizontal: S.sm,
                        }}
                    >
                        Rewind to before…
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2, paddingHorizontal: S.sm }}>
                        The chat goes back to just before the message you pick, and its text comes
                        back to edit. What came after stays in the chat this one branches from.
                    </Text>
                    <If when={list().length === 0}>
                        <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.sm }}>
                            Nothing to rewind to yet.
                        </Text>
                    </If>
                    <Scroll style={{ flexShrink: 1 }}>
                        <View style={{ gap: z(2) }}>
                            <Each of={list()} key={(u: User) => u.id}>
                                {(u, i) => (
                                    <View
                                        role="button"
                                        onPress={() => void rewindTo(u(), props.setDraft)}
                                        style={{
                                            flexDirection: 'row',
                                            gap: S.sm,
                                            alignItems: 'center',
                                            paddingHorizontal: S.sm,
                                            height: z(34),
                                            borderRadius: R.sm,
                                            backgroundColor:
                                                i() === index() ? C().selected : 'transparent',
                                        }}
                                    >
                                        <Icon name="retry" size={13} color={C().fg3} />
                                        <Text
                                            style={{
                                                flex: 1,
                                                fontSize: T.ui,
                                                color: C().fg,
                                                numberOfLines: 1,
                                                textOverflow: 'ellipsis',
                                            }}
                                        >
                                            {u().text.replace(/\s+/g, ' ')}
                                        </Text>
                                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                            {relative(u().at)}
                                        </Text>
                                    </View>
                                )}
                            </Each>
                        </View>
                    </Scroll>
                    <Text style={{ fontSize: T.meta, color: C().fg3, paddingHorizontal: S.sm }}>
                        ↑↓ choose · ↩ rewind · esc closes
                    </Text>
                </Scrim>
            </If>
            <If when={confirm()}>
                <Scrim onClose={() => confirm.set(null)} width={540}>
                    <Text
                        style={{
                            fontSize: T.title,
                            fontWeight: '600',
                            color: C().fg,
                            paddingHorizontal: S.xs,
                        }}
                    >
                        Rewind to before this message?
                    </Text>
                    <View
                        style={{
                            borderLeftWidth: 3,
                            borderColor: SEDGE,
                            paddingLeft: S.sm,
                            marginHorizontal: S.xs,
                        }}
                    >
                        <Text
                            style={{
                                fontSize: T.ui,
                                color: C().fg2,
                                numberOfLines: 2,
                                textOverflow: 'ellipsis',
                            }}
                        >
                            {confirm()?.item.text ?? ''}
                        </Text>
                    </View>
                    <If
                        when={project() && confirm()?.commit}
                        else={
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg2,
                                    paddingHorizontal: S.xs,
                                }}
                            >
                                {project()
                                    ? (skipped()[project()!] ??
                                      "There's no snapshot of the files from before this message, so only the conversation goes back.")
                                    : 'The conversation goes back; this chat has no project, so there are no files to restore.'}
                            </Text>
                        }
                    >
                        <If when={confirm()?.changes === null}>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg3,
                                    paddingHorizontal: S.xs,
                                }}
                            >
                                Comparing the files in {projectName(project())}…
                            </Text>
                        </If>
                        <If when={confirm()?.changes?.length === 0}>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg2,
                                    paddingHorizontal: S.xs,
                                }}
                            >
                                The files in {projectName(project())} are as they were then; nothing
                                would change.
                            </Text>
                        </If>
                        <If when={(confirm()?.changes?.length ?? 0) > 0}>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg2,
                                    paddingHorizontal: S.xs,
                                }}
                            >{`Restoring the files too changes ${confirm()!.changes!.length} in ${projectName(project())}:`}</Text>
                            <Scroll
                                style={{
                                    maxHeight: z(180),
                                    borderWidth: 1,
                                    borderColor: C().border,
                                    borderRadius: R.sm,
                                    backgroundColor: C().sunken,
                                }}
                            >
                                <View style={{ padding: S.sm, gap: z(3) }}>
                                    <Each of={confirm()!.changes!} key={(c: Change) => c.path}>
                                        {(c) => (
                                            <View
                                                style={{
                                                    flexDirection: 'row',
                                                    gap: S.sm,
                                                    alignItems: 'center',
                                                }}
                                            >
                                                <Icon name="file" size={12} color={C().fg3} />
                                                <Text
                                                    style={{
                                                        flex: 1,
                                                        fontSize: T.meta,
                                                        fontFamily: 'monospace',
                                                        color: C().fg,
                                                        numberOfLines: 1,
                                                        textOverflow: 'ellipsis',
                                                    }}
                                                >
                                                    {c().path}
                                                </Text>
                                                <Text
                                                    style={{
                                                        fontSize: T.meta,
                                                        color:
                                                            c().status === 'deleted'
                                                                ? '#e5534b'
                                                                : c().status === 'added'
                                                                  ? SEDGE
                                                                  : C().fg2,
                                                    }}
                                                >
                                                    {VERB[c().status]}
                                                </Text>
                                            </View>
                                        )}
                                    </Each>
                                </View>
                            </Scroll>
                        </If>
                    </If>
                    <View
                        style={{
                            flexDirection: 'row',
                            gap: S.sm,
                            justifyContent: 'flex-end',
                            marginTop: S.xs,
                        }}
                    >
                        <Button label="Cancel" onPress={() => confirm.set(null)} />
                        <Button
                            label={working() ? 'Rewinding…' : 'Conversation only'}
                            tone={confirm()?.changes?.length ? 'plain' : 'primary'}
                            disabled={working()}
                            onPress={() => void run(false)}
                        />
                        <If when={(confirm()?.changes?.length ?? 0) > 0}>
                            <Button
                                label="Conversation and files"
                                tone="primary"
                                disabled={working()}
                                onPress={() => void run(true)}
                            />
                        </If>
                    </View>
                </Scrim>
            </If>
        </>
    );
}
