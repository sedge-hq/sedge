import { Text, View } from 'nsh';
import { Menu } from 'nsh/desktop';
import { C, S, T } from './theme';
import { Button } from './ui';

/** One small native menu per facet. The button always names the current choice. */
export function Choice<T extends string>(props: {
    title: string;
    options: readonly T[];
    value: T;
    choose: (next: T) => void;
    hint?: string;
    describe?: (option: T) => string;
}) {
    return (
        <Button
            label={props.value}
            menu
            tooltip={props.hint ?? props.title}
            onPress={() =>
                void Menu.popup(
                    props.options.map((option) => ({
                        label: props.describe?.(option) ?? option,
                        checked: option === props.value,
                        onSelect: () => props.choose(option),
                    })),
                )
            }
        />
    );
}

export const pageOffset = (index: number, total: number, size: number) =>
    Math.max(0, Math.min(index, Math.ceil(total / size) - 1)) * size;

/** Page through the results in memory. Fetching another batch is an explicit
 * action, including when no items matched the current filters in this batch. */
export function Pages(props: {
    total: number;
    index: number;
    size: number;
    more: boolean;
    busy: boolean;
    go: (page: number) => void;
    load: () => void;
    unit: string;
    compact?: boolean;
}) {
    const start = () => pageOffset(props.index, props.total, props.size);
    const next = () => start() + props.size < props.total;
    const range = () => {
        const n = props.total;
        const end = Math.min(start() + props.size, n);
        const portion = n > props.size ? `${start() + 1}–${end} of ` : '';
        return (
            portion +
            n +
            (props.more ? ' loaded' : n === 1 ? ' ' + props.unit : ' ' + props.unit + 's')
        );
    };
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexWrap: 'wrap' }}>
            <Text style={{ fontSize: T.meta, color: C().fg2, flex: 1, minWidth: 80 }}>
                {props.busy && !props.total ? '' : range()}
            </Text>
            <If when={props.total > props.size}>
                <Button
                    label={props.compact ? 'Prev' : 'Previous'}
                    disabled={start() === 0 || props.busy}
                    onPress={() => props.go(start() / props.size - 1)}
                />
                <Button
                    label="Next"
                    disabled={!next() || props.busy}
                    onPress={() => props.go(start() / props.size + 1)}
                />
            </If>
            <If when={props.more}>
                <Button
                    label={
                        props.busy
                            ? 'Loading…'
                            : props.compact
                              ? 'More'
                              : props.total
                                ? 'Load more'
                                : 'Search further'
                    }
                    tooltip="Find more results with these filters"
                    disabled={props.busy}
                    onPress={props.load}
                />
            </If>
        </View>
    );
}
