// Popovers over the window. `chooseModel`: a searchable model list (type to filter by name or
// provider, Return picks the first, Esc closes). `chooseOption`: a short list of choices, each
// with a sentence saying what it does (permission mode, thinking level).
import { signal, Text, View } from 'nsh';
import { bindKeys } from './keys';
import { Input } from 'nsh/base';
import { C, R, S, SEDGE, T, z } from './theme';

export type ModelOption = { id: string; name: string; provider: string };
export type Option = { value: string; label: string; detail: string };

const query = signal('');
const open = signal<{
    options: ModelOption[];
    current: string | null;
    onPick: (id: string | null) => void;
    allowDefault: boolean;
} | null>(null);
const choice = signal<{
    title: string;
    options: Option[];
    current: string | null;
    onPick: (value: string) => void;
} | null>(null);

export function chooseModel(
    options: ModelOption[],
    current: string | null,
    onPick: (id: string | null) => void,
    allowDefault = false,
) {
    choice.set(null);
    query.set('');
    open.set({ options, current, onPick, allowDefault });
}

export function chooseOption(
    title: string,
    options: Option[],
    current: string | null,
    onPick: (value: string) => void,
) {
    open.set(null);
    choice.set({ title, options, current, onPick });
}

export function closePopovers() {
    open.set(null);
    choice.set(null);
}

/** Esc closes, bound only while a popover shows so Esc still stops a run otherwise. */
function EscapeCloses() {
    bindKeys({ escape: closePopovers }, { when: 'always' });
    return null;
}

const scrim = {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingTop: z(110),
    backgroundColor: 'rgba(0,0,0,0.25)',
} as const;
const card = () => ({
    borderRadius: z(12),
    borderWidth: 1,
    borderColor: C().border,
    backgroundColor: C().raised,
    padding: S.sm,
    gap: z(2),
    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
});

function Choices() {
    const pick = (value: string) => {
        const c = choice();
        choice.set(null);
        c?.onPick(value);
    };
    return (
        <View style={scrim} onPress={() => choice.set(null)}>
            <View onPress={() => {}} style={{ ...card(), width: z(420) }}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg3,
                        paddingHorizontal: S.md,
                        paddingTop: S.xs,
                        paddingBottom: S.sm,
                    }}
                >
                    {choice()?.title ?? ''}
                </Text>
                <Each of={choice()?.options ?? []} key={(o: Option) => o.value}>
                    {(o) => (
                        <View
                            role="button"
                            onPress={() => pick(o().value)}
                            style={{
                                flexDirection: 'row',
                                gap: S.sm,
                                paddingHorizontal: S.md,
                                paddingVertical: S.sm,
                                borderRadius: R.sm,
                                backgroundColor:
                                    choice()?.current === o().value ? C().selected : 'transparent',
                            }}
                        >
                            <View style={{ flex: 1, gap: z(2) }}>
                                <Text style={{ fontSize: T.ui, color: C().fg, fontWeight: '600' }}>
                                    {o().label}
                                </Text>
                                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                    {o().detail}
                                </Text>
                            </View>
                            <If when={choice()?.current === o().value}>
                                <Text style={{ fontSize: T.ui, color: SEDGE }}>✓</Text>
                            </If>
                        </View>
                    )}
                </Each>
            </View>
        </View>
    );
}

function Models() {
    const pick = (id: string | null) => {
        const o = open();
        open.set(null);
        o?.onPick(id);
    };
    const matches = () => {
        const q = query().toLowerCase();
        return (open()?.options ?? [])
            .filter((m) => !q || `${m.name} ${m.provider} ${m.id}`.toLowerCase().includes(q))
            .slice(0, 40);
    };
    return (
        <View style={scrim} onPress={() => open.set(null)}>
            <View onPress={() => {}} style={{ ...card(), width: z(460), maxHeight: z(440) }}>
                <Input
                    autoFocus
                    value={query()}
                    onChange={({ value }) => query.set(value)}
                    onSubmit={() => matches()[0] && pick(matches()[0]!.id)}
                    submitBehavior="submit"
                    placeholder="Search models"
                    style={{
                        fontSize: T.body,
                        paddingHorizontal: S.md,
                        paddingVertical: S.sm,
                        borderWidth: 0,
                        backgroundColor: 'transparent',
                        color: C().fg,
                        placeholderColor: C().fg3,
                    }}
                />
                <View style={{ height: 1, backgroundColor: C().border, marginVertical: S.xs }} />
                <If when={open()?.allowDefault}>
                    <View
                        role="button"
                        onPress={() => pick(null)}
                        style={{
                            height: z(30),
                            paddingHorizontal: S.md,
                            justifyContent: 'center',
                            borderRadius: R.sm,
                        }}
                    >
                        <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                            Default (the daemon's)
                        </Text>
                    </View>
                </If>
                <View style={{ overflow: 'hidden', flexShrink: 1 }}>
                    <Each of={matches()} key={(m: ModelOption) => m.id}>
                        {(m, i) => (
                            <View
                                role="button"
                                onPress={() => pick(m().id)}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: S.sm,
                                    height: z(30),
                                    paddingHorizontal: S.md,
                                    borderRadius: R.sm,
                                    backgroundColor: i() === 0 ? C().selected : 'transparent',
                                }}
                            >
                                <Text
                                    style={{
                                        flex: 1,
                                        fontSize: T.ui,
                                        color: C().fg,
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {m().name}
                                </Text>
                                <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                    {m().provider}
                                </Text>
                                <If when={open()?.current === m().id}>
                                    <Text style={{ fontSize: T.meta, color: SEDGE }}>✓</Text>
                                </If>
                            </View>
                        )}
                    </Each>
                </View>
            </View>
        </View>
    );
}

export function ModelPicker() {
    return (
        <>
            <If when={open() || choice()}>
                <EscapeCloses />
            </If>
            <If when={open()}>
                <Models />
            </If>
            <If when={choice()}>
                <Choices />
            </If>
        </>
    );
}
