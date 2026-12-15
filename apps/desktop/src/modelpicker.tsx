// Popovers over the window. `chooseModel`: a searchable model list (type to filter by name or
// provider, Return picks the first, Esc closes). `chooseOption`: a short list of choices, each
// with a sentence saying what it does (permission mode, thinking level) or a line each (a chat's
// tree); more than a few get the same search, and a line each. `chooseModels`: the model list with a tick on each one you pick.
import { computed, Image, List, Scroll, signal, Text, View, windowSize, type ListRef } from 'nsh';
import { markSource, providerMark } from './brand';
import { Icon } from './glyphs';
import { Button, IconButton, tip } from './ui';
import { screen } from './shell';
import { bindKeys } from './keys';
import { Input } from 'nsh/base';
import { fuzzyFilter } from './fuzzy';
import { listScroller } from './list-scroll';
import { modelRows, remember, modelFeatures, providerLabel, type ModelOption } from './model-order';
import { prefs, setPref, words } from './prefs';
import { Popup } from './popup';
import { endpoints, pi } from './store';
import { actionColor, C, R, S, T, z } from './theme';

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

/** A chooser is open (models or a list): what's under it, a terminal Ghostty draws, hides. */
export const choosing = () => open() !== null || choice() !== null;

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
            {/* Every list searches, short or long: its title over the field. */}
            <Text
                style={{
                    fontSize: T.meta,
                    color: C().fg3,
                    paddingHorizontal: S.md,
                    paddingTop: S.xs,
                }}
            >
                {choice()?.title ?? ''}
            </Text>
            <Input
                autoFocus
                value={query()}
                onChange={({ value }) => (query.set(value), choiceAt.set(0), list.top())}
                submitBehavior="submit"
                accessibilityLabel={choice()?.title ?? 'Search'}
                placeholder="Type to search"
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
                                <Text style={{ fontSize: T.ui, color: actionColor() }}>✓</Text>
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

/** A group's title, including names for the user's own endpoints. */
const groupName = (label: string) =>
    label === 'sedge-local'
        ? `On ${words.computer}`
        : (endpoints().find((e) => e.id === label)?.name ?? providerLabel(label));

function Models() {
    const scroll: { ref?: ListRef; offset: number; size: number } = { offset: 0, size: 0 };
    const highlight = signal(0);
    const local = signal(false);
    const rowHeight = () => z(48);
    const heading = () => z(26);
    const listHeight = () => Math.max(z(96), Math.min(z(440), windowSize().height - z(260)));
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
    const ticked = (id: string) => open()?.several?.ids().includes(id) ?? false;
    const hasLocal = computed(() => open()?.options.some((m) => m.provider === 'sedge-local'));
    // Rebuild on a search or source change. Moving the pointer and pressing arrows never
    // sort a list or search for a row. One cell per model, with its heading in the first.
    const list = computed(() => {
        const o = open();
        const all = o?.options ?? [];
        const rows = modelRows(local() ? all.filter((m) => m.provider === 'sedge-local') : all, {
            query: query(),
            current: o?.current ?? null,
            recent: o?.several ? [] : (prefs().recentModels ?? []),
            first: o?.several ? [] : pi.firstModels(),
        });
        let header = '';
        let height = 0;
        const items = rows.flatMap((row) => {
            if (row.kind === 'header') {
                header = groupName(row.label);
                return [];
            }
            const label = header;
            header = '';
            const top = height;
            height += rowHeight() + (label ? heading() : 0);
            const m = row.option;
            const description = [groupName(m.provider), ...modelFeatures(m)].join(' · ');
            return [{ ...row, header: label, top, bottom: height, description }];
        });
        return { items, height };
    });
    const reset = () => {
        highlight.set(0);
        scroll.offset = 0;
        scroll.ref?.scrollToOffset({ offset: 0, animated: false });
    };
    const filter = (text: string) => {
        query.set(text);
        reset();
    };
    const move = (to: number) => {
        const all = list().items;
        if (!all.length) return;
        const index = Math.max(0, Math.min(all.length - 1, to));
        highlight.set(index);
        const { top, bottom } = all[index]!;
        const visible = scroll.size || listHeight();
        if (
            top < scroll.offset ||
            bottom > scroll.offset + visible ||
            index === 0 ||
            index === all.length - 1
        )
            scroll.ref?.scrollToIndex({
                index,
                viewPosition: index === 0 || top < scroll.offset ? 0 : 1,
                animated: false,
            });
    };
    devKeys.down = () => move(highlight() + 1);
    const page = () => Math.max(1, Math.floor((scroll.size || listHeight()) / rowHeight()) - 1);
    bindKeys(
        {
            up: () => move(highlight() - 1),
            down: () => move(highlight() + 1),
            pageup: () => move(highlight() - page()),
            pagedown: () => move(highlight() + page()),
            home: () => move(0),
            end: () => move(list().items.length - 1),
        },
        { when: 'always' },
    );
    const submit = () => {
        const selected = list().items[highlight()];
        if (selected) pick(selected.option.id);
    };
    const empty = () => !open()?.options.length;
    return (
        <Popup
            label="Choose a model"
            onClose={closePopovers}
            width={536}
            top={86}
            style={{ padding: S.sm, gap: S.xs }}
        >
            <View
                style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: S.md, gap: S.xs }}
            >
                <Icon name="search" size={16} color={C().fg2} />
                <Input
                    autoFocus
                    value={query()}
                    onChange={({ value }) => filter(value)}
                    onSubmit={submit}
                    submitBehavior="submit"
                    placeholder={
                        open()?.several
                            ? 'Choose models to show first'
                            : 'Search by model or provider'
                    }
                    style={{ ...SEARCH(), flex: 1, height: z(38) }}
                />
                <If when={!!query()}>
                    <IconButton name="x" label="Clear search" onPress={() => filter('')} />
                </If>
                <If when={hasLocal()}>
                    <Button
                        icon="chip"
                        label={local() ? 'Show all' : 'On device'}
                        onPress={() => {
                            local.set(!local());
                            reset();
                        }}
                    />
                </If>
            </View>
            <View style={{ height: 1, backgroundColor: C().border }} />
            <If when={open()?.allowDefault}>
                <View style={{ alignItems: 'flex-start', padding: S.xs }}>
                    <Button label="Use sedge’s default" icon="retry" onPress={() => pick(null)} />
                </View>
            </If>
            <If when={list().items.length === 0}>
                <View style={{ gap: S.md, alignItems: 'flex-start', padding: S.lg }}>
                    <Text style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}>
                        {empty() ? 'Connect a model to get started' : 'No matching models'}
                    </Text>
                    <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                        {empty()
                            ? 'Sign in with a provider or set up a model on this computer.'
                            : 'Try the provider’s name or a shorter search.'}
                    </Text>
                    <If
                        when={empty()}
                        else={
                            <Button
                                label="Show all models"
                                onPress={() => {
                                    local.set(false);
                                    filter('');
                                }}
                            />
                        }
                    >
                        <Button
                            label="Open Models"
                            tone="primary"
                            onPress={() => {
                                closePopovers();
                                screen.set('models');
                            }}
                        />
                    </If>
                </View>
            </If>
            <List
                ref={(r) => (scroll.ref = r)}
                each={list().items}
                keyExtractor={(item) => item.key}
                estimatedItemSize={rowHeight()}
                onScroll={(e) => {
                    scroll.offset = e.offset.y;
                    scroll.size = e.size.height;
                }}
                style={{ height: Math.min(listHeight(), list().height), flexShrink: 1 }}
            >
                {(item, index) => (
                    <View>
                        <If when={!!item().header}>
                            <View
                                style={{
                                    height: heading(),
                                    paddingHorizontal: S.md,
                                    justifyContent: 'center',
                                }}
                            >
                                <Text
                                    style={{ fontSize: T.meta, fontWeight: '600', color: C().fg2 }}
                                >
                                    {item().header}
                                </Text>
                            </View>
                        </If>
                        <View
                            role="button"
                            accessibilityLabel={item().option.name}
                            accessibilityState={{
                                selected: item().current || ticked(item().option.id),
                            }}
                            tooltip={tip(item().option.id)}
                            onPress={() => pick(item().option.id)}
                            onMouseEnter={() => highlight.set(index())}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: S.md,
                                height: rowHeight(),
                                paddingHorizontal: S.md,
                                borderRadius: R.sm,
                                backgroundColor:
                                    index() === highlight() ? C().selected : 'transparent',
                            }}
                        >
                            <View
                                style={{
                                    width: z(28),
                                    height: z(28),
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    borderRadius: R.sm,
                                    backgroundColor: C().sunken,
                                }}
                            >
                                <Image
                                    src={markSource(
                                        item().option.provider === 'sedge-local'
                                            ? 'system'
                                            : (providerMark(item().option.provider) ?? 'model'),
                                        C().fg,
                                    )}
                                    style={{ width: z(17), height: z(17) }}
                                />
                            </View>
                            <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                                <Text
                                    style={{
                                        fontSize: T.body,
                                        fontWeight: '500',
                                        color: C().fg,
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {item().option.name}
                                </Text>
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        color: C().fg2,
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {item().description}
                                </Text>
                            </View>
                            <If when={item().current || ticked(item().option.id)}>
                                <Text style={{ fontSize: T.meta, color: C().fg }}>
                                    {item().current ? 'Current' : 'Show first'}
                                </Text>
                                <Icon name="check" size={15} color={actionColor()} />
                            </If>
                        </View>
                    </View>
                )}
            </List>
            <If when={list().items.length > 0}>
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.md,
                        paddingHorizontal: S.md,
                        paddingVertical: S.sm,
                        borderTopWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Text
                        style={{ fontSize: T.meta, color: C().fg2, flex: 1 }}
                    >{`${list().items.length} ${list().items.length === 1 ? 'model' : 'models'}`}</Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        ↑ ↓ Move ↵ Choose Esc Close
                    </Text>
                </View>
            </If>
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
