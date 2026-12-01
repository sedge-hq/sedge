// Popovers over the window. `chooseModel`: a searchable model list (type to filter by name or
// provider, Return picks the first, Esc closes). `chooseOption`: a short list of choices, each
// with a sentence saying what it does (permission mode, thinking level).
import { Scroll, signal, Text, View, windowSize, type ScrollRef } from 'nsh';
import { bindKeys } from './keys';
import { Input } from 'nsh/base';
import { modelRows, remember, type ModelOption, type Row } from './model-order';
import { prefs, setPref } from './prefs';
import { C, R, S, SEDGE, T, z } from './theme';

export type { ModelOption };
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

const choiceAt = signal(0);

function Choices() {
    const pick = (value: string) => {
        const c = choice();
        choice.set(null);
        c?.onPick(value);
    };
    // ↑↓ (and Home, End) move the highlight from the current choice; Return picks it.
    const options = () => choice()?.options ?? [];
    choiceAt.set(
        Math.max(
            0,
            options().findIndex((o) => o.value === choice()?.current),
        ),
    );
    const move = (to: number) => choiceAt.set(Math.max(0, Math.min(options().length - 1, to)));
    bindKeys(
        {
            up: () => move(choiceAt() - 1),
            down: () => move(choiceAt() + 1),
            home: () => move(0),
            end: () => move(options().length - 1),
            enter: () => options()[choiceAt()] && pick(options()[choiceAt()]!.value),
        },
        { when: 'always' },
    );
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
                    {(o, i) => (
                        <View
                            role="button"
                            onPress={() => pick(o().value)}
                            onMouseEnter={() => choiceAt.set(i())}
                            style={{
                                flexDirection: 'row',
                                gap: S.sm,
                                paddingHorizontal: S.md,
                                paddingVertical: S.sm,
                                borderRadius: R.sm,
                                backgroundColor: choiceAt() === i() ? C().selected : 'transparent',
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

/** DEV: the open model list's keys, for the dev command file. */
export const devKeys: { down?: () => void } = {};

const ROW = z(30);
const HEAD = z(24);
/** The highlighted model row (an index into the model rows only). */
const highlight = signal(0);
/** Where the list is scrolled to, and how tall it shows. */
const scrolled = { offset: 0, size: 0 };

function Models() {
    const scroll: { ref?: ScrollRef } = {};
    scrolled.offset = 0;
    scrolled.size = 0;
    const pick = (id: string | null) => {
        const o = open();
        open.set(null);
        if (id) setPref('recentModels', remember(prefs().recentModels ?? [], id));
        o?.onPick(id);
    };
    const rows = () =>
        modelRows(open()?.options ?? [], {
            query: query(),
            current: open()?.current ?? null,
            recent: prefs().recentModels ?? [],
        });
    const choices = () => rows().filter((r) => r.kind === 'model');
    // Starts on the current model, and on the first match after each change to the search.
    const start = () => {
        const at = choices().findIndex((r) => r.kind === 'model' && r.current);
        highlight.set(!query() && at >= 0 ? at : 0);
    };
    start();
    /** Moves the highlight by `by` (clamped) and scrolls it into view. */
    const move = (to: number) => {
        const count = choices().length;
        if (!count) return;
        highlight.set(Math.max(0, Math.min(count - 1, to)));
        // The row's place in the list: headers and rows have fixed heights.
        let y = 0;
        let seen = -1;
        for (const r of rows()) {
            if (r.kind === 'model' && ++seen === highlight()) break;
            y += r.kind === 'model' ? ROW : HEAD;
        }
        // A header right above the first row of its group comes along.
        const top = y - (y > 0 ? HEAD : 0);
        if (top < scrolled.offset) scroll.ref?.scrollTo({ y: Math.max(0, top), animated: false });
        // Before the list has scrolled, its height is the one it was given.
        else if (y + ROW > scrolled.offset + (scrolled.size || listHeight()))
            scroll.ref?.scrollTo({ y: y + ROW - (scrolled.size || listHeight()), animated: false });
    };
    devKeys.down = () => move(highlight() + 1);
    const page = () => Math.max(1, Math.floor((scrolled.size || listHeight()) / ROW) - 1);
    bindKeys(
        {
            up: () => move(highlight() - 1),
            down: () => move(highlight() + 1),
            pageup: () => move(highlight() - page()),
            pagedown: () => move(highlight() + page()),
            home: () => move(0),
            end: () => move(choices().length - 1),
        },
        { when: 'always' },
    );
    const chosen = () => {
        const r = choices()[highlight()];
        return r?.kind === 'model' ? r.option.id : null;
    };
    // The card fits the window below the scrim's top padding, with room to spare.
    const listHeight = () =>
        Math.max(z(120), Math.min(z(420), windowSize().height - z(110) - z(140)));
    return (
        <View style={scrim} onPress={() => open.set(null)}>
            <View onPress={() => {}} style={{ ...card(), width: z(460) }}>
                <Input
                    autoFocus
                    value={query()}
                    onChange={({ value }) => (
                        query.set(value),
                        start(),
                        scroll.ref?.scrollTo({ y: 0 })
                    )}
                    onSubmit={() => chosen() && pick(chosen())}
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
                <If when={choices().length === 0}>
                    <Text
                        style={{
                            fontSize: T.ui,
                            color: C().fg3,
                            paddingHorizontal: S.md,
                            paddingVertical: S.sm,
                        }}
                    >
                        {`No model matches "${query()}".`}
                    </Text>
                </If>
                {/* Scrolls with the wheel or touchpad (a scroll bar shows while it does); ↑↓,
                    Page Up/Down, Home and End move the highlight and keep it in view. */}
                <Scroll
                    ref={(r) => (scroll.ref = r)}
                    onScroll={(e) => (
                        (scrolled.offset = e.offset.y),
                        (scrolled.size = e.size.height)
                    )}
                    style={{ maxHeight: listHeight(), flexShrink: 1 }}
                >
                    <Each of={rows()} key={(r: Row) => r.key}>
                        {(r) => {
                            const row = r();
                            if (row.kind === 'header')
                                return (
                                    <Text
                                        style={{
                                            height: HEAD,
                                            paddingHorizontal: S.md,
                                            paddingTop: z(8),
                                            fontSize: T.meta,
                                            fontWeight: '600',
                                            color: C().fg3,
                                        }}
                                    >
                                        {row.label}
                                    </Text>
                                );
                            const index = () => choices().findIndex((c) => c.key === row.key);
                            return (
                                <View
                                    role="button"
                                    onPress={() => pick(row.option.id)}
                                    onMouseEnter={() => highlight.set(index())}
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                        height: ROW,
                                        paddingHorizontal: S.md,
                                        borderRadius: R.sm,
                                        backgroundColor:
                                            index() === highlight() ? C().selected : 'transparent',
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
                                        {row.option.name}
                                    </Text>
                                    <If when={row.current}>
                                        <Text style={{ fontSize: T.meta, color: SEDGE }}>
                                            ✓ current
                                        </Text>
                                    </If>
                                </View>
                            );
                        }}
                    </Each>
                </Scroll>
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
