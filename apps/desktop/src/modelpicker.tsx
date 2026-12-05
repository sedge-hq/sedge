// Popovers over the window. `chooseModel`: a searchable model list (type to filter by name or
// provider, Return picks the first, Esc closes). `chooseOption`: a short list of choices, each
// with a sentence saying what it does (permission mode, thinking level) or a line each (a chat's
// tree); more than a few get the same search, and a line each. `chooseModels`: the model list with a tick on each one you pick.
import { Scroll, signal, Text, View, windowSize, type ScrollRef } from 'nsh';
import { bindKeys } from './keys';
import { Input } from 'nsh/base';
import { fuzzyFilter } from './fuzzy';
import { listScroller } from './list-scroll';
import { modelRows, remember, type ModelOption, type Row } from './model-order';
import { prefs, setPref, words } from './prefs';
import { Popup } from './popup';
import { endpoints, pi } from './store';
import { C, R, S, SEDGE, T, z } from './theme';

export type { ModelOption };
/** Without a `detail` it's one line; `dim` sets it back. */
export type Option = { value: string; label: string; detail?: string; dim?: boolean };

const query = signal('');
const open = signal<{
    options: ModelOption[];
    current: string | null;
    onPick: (id: string | null) => void;
    allowDefault: boolean;
    /** Picking several: which, and what to do when they change. */
    several?: { ids: () => string[]; onChange: (ids: string[]) => void };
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

/** Several models, ticked one by one; the list stays open until Esc. */
export function chooseModels(
    options: ModelOption[],
    ids: () => string[],
    onChange: (ids: string[]) => void,
) {
    choice.set(null);
    query.set('');
    open.set({
        options,
        current: null,
        onPick: () => undefined,
        allowDefault: false,
        several: { ids, onChange },
    });
}

export function chooseOption(
    title: string,
    options: Option[],
    current: string | null,
    onPick: (value: string) => void,
) {
    open.set(null);
    query.set('');
    choice.set({ title, options, current, onPick });
}

export function closePopovers() {
    open.set(null);
    choice.set(null);
}

/** The search field both lists have at their top. */
const SEARCH = () => ({
    fontSize: T.body,
    paddingHorizontal: S.md,
    paddingVertical: S.sm,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: C().fg,
    placeholderColor: C().fg3,
});

const choiceAt = signal(0);
/** A one-line choice's height. */
const LINE = z(30);
/** A list longer than this has a search, and its choices a line each. */
const FEW = 8;

function Choices() {
    const pick = (value: string) => {
        const c = choice();
        choice.set(null);
        c?.onPick(value);
    };
    // ↑↓ (and Home, End) move the highlight from the current choice; Return picks it.
    const all = () => choice()?.options ?? [];
    const long = () => all().length > FEW;
    const options = () =>
        query().trim()
            ? fuzzyFilter(all(), query(), (o) => [o.label.trim(), o.detail ?? ''])
            : all();
    /** Two lines: what it is, and a sentence under it. */
    const tall = (o: Option) => !!o.detail && !long();
    choiceAt.set(
        Math.max(
            0,
            options().findIndex((o) => o.value === choice()?.current),
        ),
    );
    // Room for a title above and the window's edge below; a long list scrolls.
    const listHeight = () => Math.max(z(160), windowSize().height - z(110) - z(110));
    const list = listScroller(listHeight);
    const heightOf = (o: Option) => (tall(o) ? z(54) : LINE);
    const move = (to: number) => {
        choiceAt.set(Math.max(0, Math.min(options().length - 1, to)));
        const above = options().slice(0, choiceAt());
        const at = options()[choiceAt()];
        if (at)
            list.show(
                above.reduce((sum, o) => sum + heightOf(o), 0),
                heightOf(at),
            );
    };
    // The current one can be far down (a long chat's last message): shown once the list is laid out.
    setTimeout(() => choiceAt() > 0 && move(choiceAt()), 50);
    bindKeys(
        {
            up: () => move(choiceAt() - 1),
            down: () => move(choiceAt() + 1),
            home: () => move(0),
            end: () => move(options().length - 1),
            pageup: () => move(choiceAt() - list.rows(LINE)),
            pagedown: () => move(choiceAt() + list.rows(LINE)),
            enter: () => options()[choiceAt()] && pick(options()[choiceAt()]!.value),
        },
        { when: 'always' },
    );
    return (
        <Popup
            label={choice()?.title ?? 'Choose'}
            onClose={closePopovers}
            width={all().some((o) => o.detail) ? (long() ? 460 : 420) : 620}
            top={110}
            style={{ padding: S.sm, gap: z(2) }}
        >
            <If
                when={long()}
                else={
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
                }
            >
                <Input
                    autoFocus
                    value={query()}
                    onChange={({ value }) => (query.set(value), choiceAt.set(0), list.top())}
                    submitBehavior="submit"
                    accessibilityLabel={choice()?.title ?? 'Search'}
                    placeholder={`${choice()?.title ?? ''}: type to search`}
                    style={SEARCH()}
                />
                <View style={{ height: 1, backgroundColor: C().border, marginVertical: S.xs }} />
                <If when={options().length === 0}>
                    <Text
                        style={{
                            fontSize: T.ui,
                            color: C().fg3,
                            paddingHorizontal: S.md,
                            paddingVertical: S.sm,
                        }}
                    >
                        {`Nothing matches "${query()}".`}
                    </Text>
                </If>
            </If>
            <Scroll
                ref={list.ref}
                onScroll={list.onScroll}
                style={{ maxHeight: listHeight(), flexShrink: 1 }}
            >
                <Each of={options()} key={(o: Option) => o.value}>
                    {(o, i) => (
                        <View
                            role="button"
                            onPress={() => pick(o().value)}
                            onMouseEnter={() => choiceAt.set(i())}
                            style={{
                                flexDirection: 'row',
                                alignItems: tall(o()) ? 'flex-start' : 'center',
                                gap: S.sm,
                                paddingHorizontal: S.md,
                                paddingVertical: tall(o()) ? S.sm : 0,
                                height: tall(o()) ? undefined : LINE,
                                borderRadius: R.sm,
                                backgroundColor: choiceAt() === i() ? C().selected : 'transparent',
                            }}
                        >
                            <View style={{ flex: 1, gap: z(2) }}>
                                <Text
                                    style={{
                                        fontSize: T.ui,
                                        color: o().dim ? C().fg3 : C().fg,
                                        fontWeight: tall(o()) ? '600' : '400',
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {o().label}
                                </Text>
                                <If when={tall(o())}>
                                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                        {o().detail ?? ''}
                                    </Text>
                                </If>
                            </View>
                            <If when={o().detail && !tall(o())}>
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        color: C().fg3,
                                        flexShrink: 1,
                                        maxWidth: z(240),
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {o().detail ?? ''}
                                </Text>
                            </If>
                            <If when={choice()?.current === o().value}>
                                <Text style={{ fontSize: T.ui, color: SEDGE }}>✓</Text>
                            </If>
                        </View>
                    )}
                </Each>
            </Scroll>
        </Popup>
    );
}

/** DEV: the open model list's keys, for the dev command file. */
export const devKeys: { down?: () => void } = {};

/** A group's title: its provider's id, but what sedge adds goes by the name people know. */
const groupName = (label: string) =>
    label === 'sedge-local'
        ? `On ${words.computer}`
        : (endpoints().find((e) => e.id === label)?.name ?? label);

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
        if (o?.several) {
            if (!id) return;
            const ids = o.several.ids();
            return o.several.onChange(
                ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
            );
        }
        open.set(null);
        if (id) setPref('recentModels', remember(prefs().recentModels ?? [], id));
        o?.onPick(id);
    };
    const rows = () =>
        modelRows(open()?.options ?? [], {
            query: query(),
            current: open()?.current ?? null,
            recent: open()?.several ? [] : (prefs().recentModels ?? []),
            // Not while picking them: rows would move under the pointer.
            first: open()?.several ? [] : pi.firstModels(),
        });
    const ticked = (id: string) => open()?.several?.ids().includes(id) ?? false;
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
        <Popup
            label="Choose a model"
            onClose={closePopovers}
            width={460}
            top={110}
            style={{ padding: S.sm, gap: z(2) }}
        >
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
                placeholder={
                    open()?.several ? 'Your models, listed first: search and pick' : 'Search models'
                }
                style={SEARCH()}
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
                    <Text style={{ fontSize: T.ui, color: C().fg2 }}>Default (the daemon's)</Text>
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
                onScroll={(e) => ((scrolled.offset = e.offset.y), (scrolled.size = e.size.height))}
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
                                    {groupName(row.label)}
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
                                <If when={row.current || ticked(row.option.id)}>
                                    <Text style={{ fontSize: T.meta, color: SEDGE }}>
                                        {row.current ? '✓ current' : '✓'}
                                    </Text>
                                </If>
                            </View>
                        );
                    }}
                </Each>
            </Scroll>
        </Popup>
    );
}

export function ModelPicker() {
    return (
        <>
            <If when={open()}>
                <Models />
            </If>
            <If when={choice()}>
                <Choices />
            </If>
        </>
    );
}
