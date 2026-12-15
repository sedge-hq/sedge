// Open from Agents or while choosing who will handle a signal or channel.
import { Scroll, signal, type Signal, Text, View, windowSize } from 'nsh';
import { Input } from 'nsh/base';
import { pickModel } from '../pickers';
import { Popup } from '../popup';
import { agents, daemon, failure, models, refresh } from '../store';
import { C, R, S, T, z, DANGER } from '../theme';
import { Button, Muted } from '../ui';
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

const ideas = [
    {
        name: 'Planner',
        purpose: 'Help me plan my week. Ask about deadlines and leave room for breaks.',
    },
    {
        name: 'Researcher',
        purpose: 'Compare options, cite sources and point out what is still uncertain.',
    },
    { name: 'Editor', purpose: 'Make my writing easier to follow while keeping my voice.' },
];

function NewAgentFields(props: {
    onCreated: (name: string) => void;
    onCancel: () => void;
    busy: Signal<boolean>;
}) {
    const name = signal('');
    const purpose = signal('');
    const model = signal<string | null>(null);
    const issue = signal('');
    const busy = props.busy;
    const slug = () => agentName(name());
    const invalid = () => {
        const id = slug();
        if (!name().trim()) return '';
        if (!/^[a-z]/.test(id)) return 'Start with a letter from a to z.';
        if (id.length > 32) return 'Keep the name to 32 characters or fewer.';
        if (id === 'main' || agents().some((a) => a.name === id))
            return 'That name is taken. Try another one.';
        return '';
    };
    // Let someone try a different example, but never replace a field they have edited.
    const example = signal<(typeof ideas)[number] | null>(null);
    const canFillName = () => !name().trim() || name() === example()?.name;
    const canFillPurpose = () => !purpose().trim() || purpose() === example()?.purpose;
    const useIdea = (idea: (typeof ideas)[number]) => {
        if (canFillName()) name.set(idea.name);
        if (canFillPurpose()) purpose.set(idea.purpose);
        example.set(idea);
        issue.set('');
    };
    const ready = () => !busy() && !!slug() && !invalid() && !!purpose().trim();
    const create = async () => {
        if (!ready()) return;
        const id = slug();
        busy.set(true);
        issue.set('');
        try {
            await daemon.call('SaveAgent', {
                name: id,
                purpose: purpose().trim(),
                connections: null,
                ...(model() ? { model: model() } : {}),
            });
            await refresh();
            props.onCreated(id);
        } catch (error) {
            issue.set(failure(error));
        } finally {
            busy.set(false);
        }
    };
    const choose = () =>
        pickModel(
            (models()?.available ?? []).map((m) => m.id),
            model(),
            (id) => model.set(id),
            true,
        );
    const field = (text: string) => (
        <Text style={{ fontSize: T.ui, fontWeight: '500', color: C().fg }}>{text}</Text>
    );
    return (
        <View style={{ gap: S.md }}>
            <Scroll style={{ maxHeight: Math.max(z(145), windowSize().height - z(223)) }}>
                <View style={{ gap: S.sm, padding: S.xs }}>
                    <View style={{ flexDirection: 'row', gap: S.xs, flexWrap: 'wrap' }}>
                        {ideas.map((idea) => (
                            <Button
                                label={idea.name}
                                disabled={busy() || (!canFillName() && !canFillPurpose())}
                                tooltip={
                                    !canFillName() && !canFillPurpose()
                                        ? 'Clear a field to try an example.'
                                        : idea.purpose
                                }
                                onPress={() => useIdea(idea)}
                            />
                        ))}
                    </View>
                    {field('Name')}
                    <Input
                        accessibilityLabel="Agent name"
                        value={name()}
                        placeholder="Reading list"
                        onChange={({ value }) => {
                            name.set(value);
                            issue.set('');
                        }}
                        style={inputStyle()}
                    />
                    <If
                        when={!!invalid()}
                        else={
                            <If when={!!slug() && slug() !== name().trim()}>
                                <Muted>{'Saved as ' + slug()}</Muted>
                            </If>
                        }
                    >
                        <Text style={{ fontSize: T.meta, color: DANGER }}>{invalid()}</Text>
                    </If>
                    {field('What should this agent do?')}
                    <Input
                        multiline
                        accessibilityLabel="Agent purpose"
                        value={purpose()}
                        placeholder="Summarize articles I share and keep a list of what to read next."
                        onChange={({ value }) => {
                            purpose.set(value);
                            issue.set('');
                        }}
                        style={{ ...inputStyle(), minHeight: z(64) }}
                    />
                    <If when={!!models()?.available.length}>
                        <View style={{ gap: S.sm, alignItems: 'flex-start' }}>
                            {field('Model')}
                            <Button
                                menu
                                wrap
                                label={
                                    models()?.available.find((m) => m.id === model())?.name ??
                                    model() ??
                                    'Use sedge’s default'
                                }
                                onPress={choose}
                                disabled={busy()}
                            />
                        </View>
                    </If>
                    <If when={issue()}>
                        <Text style={{ fontSize: T.meta, color: DANGER }}>{issue()}</Text>
                    </If>
                </View>
            </Scroll>
            <View style={{ flexDirection: 'row', gap: S.sm, justifyContent: 'flex-end' }}>
                <Button label="Cancel" disabled={busy()} onPress={props.onCancel} />
                <Button
                    label={busy() ? 'Creating…' : 'Create agent'}
                    tone="primary"
                    disabled={!ready()}
                    onPress={() => void create()}
                />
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
    const busy = signal(false);
    const close = () => {
        if (!busy()) newAgentSheet.set(null);
    };
    return (
        <If when={newAgentSheet()}>
            <Popup
                label="New agent"
                onClose={close}
                width={490}
                top={40}
                bottom={16}
                backdropCloses={false}
                style={{ padding: S.xl, gap: S.md }}
            >
                <View style={{ gap: z(4) }}>
                    <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        New agent
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        Each agent has its own conversation and memory. Start with an example or
                        describe what you need.
                    </Text>
                </View>
                <NewAgentFields
                    onCreated={(n) => {
                        const then = newAgentSheet()?.created;
                        newAgentSheet.set(null);
                        then?.(n);
                    }}
                    onCancel={close}
                    busy={busy}
                />
            </Popup>
        </If>
    );
}
