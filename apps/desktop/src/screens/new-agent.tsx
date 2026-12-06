// Making an agent where you need one: a sheet from a channel's or signal's "Handled by" and from
// the sidebar's Agents. SaveAgent with a name and a purpose; the daemon
// checks the name and says what's wrong. The agent's own settings are on its page afterwards.
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Popup } from '../popup';
import { agents, daemon, failure, refresh } from '../store';
import { C, R, S, T, z, DANGER } from '../theme';
import { Button } from '../ui';
import { openAgent } from './agent';

/** A name sedge would take: what you typed, lowercased, with dashes for spaces. */
export const agentName = (typed: string) =>
    typed
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '');

const inputStyle = () => ({
    fontSize: T.ui,
    paddingHorizontal: S.sm,
    paddingVertical: z(6),
    borderWidth: 1,
    borderColor: C().border,
    borderRadius: R.sm,
    color: C().fg,
    backgroundColor: C().sunken,
    placeholderColor: C().fg3,
});

/** Name and purpose, and Create: calls `onCreated` with the new agent's name. */
function NewAgentFields(props: { onCreated: (name: string) => void; onCancel: () => void }) {
    const name = signal('');
    const purpose = signal('');
    const problem = signal('');
    const busy = signal(false);
    const create = async () => {
        const n = agentName(name());
        if (agents().some((a) => a.name === n))
            return problem.set(`There's already an agent called ${n}.`);
        busy.set(true);
        problem.set('');
        try {
            await daemon.call('SaveAgent', { name: n, purpose: purpose(), connections: null });
            await refresh();
            props.onCreated(n);
        } catch (error) {
            problem.set(failure(error));
        } finally {
            busy.set(false);
        }
    };
    return (
        <View style={{ gap: S.sm }}>
            <Input
                value={name()}
                placeholder="Name: ci-watcher, inbox, research"
                onChange={({ value }) => name.set(value)}
                style={inputStyle()}
            />
            <Input
                value={purpose()}
                placeholder="What it's for: watches CI and tells me what broke"
                onChange={({ value }) => purpose.set(value)}
                style={inputStyle()}
            />
            <If when={problem()}>
                <Text style={{ fontSize: T.meta, color: DANGER }}>{problem()}</Text>
            </If>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
                <Button
                    label={busy() ? 'Creating…' : 'Create agent'}
                    tone="primary"
                    disabled={busy() || !agentName(name()) || !purpose().trim()}
                    onPress={() => void create()}
                />
                <Button label="Cancel" onPress={props.onCancel} />
            </View>
        </View>
    );
}

/**
 * The New agent sheet, open with what to do with the new agent: the sidebar opens its page, a
 * channel's or signal's form picks it to handle them.
 */
export const newAgentSheet = signal<{ readonly created: (name: string) => void } | null>(null);

/** Opens the sheet; `created` gets the new agent's name (default: its page opens). */
export const askNewAgent = (created: (name: string) => void = openAgent) =>
    newAgentSheet.set({ created });

export function NewAgentSheet() {
    return (
        <If when={newAgentSheet()}>
            <Popup
                label="New agent"
                onClose={() => newAgentSheet.set(null)}
                width={460}
                top={110}
                backdropCloses={false}
                style={{ padding: S.xl, gap: S.md }}
            >
                <View style={{ gap: z(4) }}>
                    <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        New agent
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        An agent has its own conversation, memory and settings. Give it channels and
                        signals to handle from their forms, or tell it what to do.
                    </Text>
                </View>
                <NewAgentFields
                    onCreated={(n) => {
                        const then = newAgentSheet()?.created;
                        newAgentSheet.set(null);
                        then?.(n);
                    }}
                    onCancel={() => newAgentSheet.set(null)}
                />
            </Popup>
        </If>
    );
}
