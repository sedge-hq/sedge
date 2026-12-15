import { Image, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import type { Starter } from '../../../packages/core/src/starters';
import habits from '../assets/docs/app-habits.png';
import board from '../assets/docs/app-board.png';
import week from '../assets/docs/app-mission.png';
import { C, R, S, T, z } from './theme';
import { Button, focusRing, tip } from './ui';
import { Icon } from './glyphs';

const samples: Record<string, typeof habits> = {
    'Habit tracker': habits,
    'Project board': board,
    'My week': week,
};

export function StarterGallery(props: {
    title: string;
    starters: readonly Starter[];
    query?: string;
    choose: (s: Starter) => void;
    preview?: boolean;
    limit?: number;
}) {
    const expanded = signal(false);
    const width = signal(0);
    const columns = () => Math.max(1, Math.min(3, Math.floor((width() + S.md) / (z(252) + S.md))));
    const cardWidth = () => Math.floor((width() - S.md * (columns() - 1)) / columns());
    const matching = () => {
        const q = props.query?.trim().toLowerCase();
        return props.starters.filter(
            (s) => !q || [s.title, s.detail, props.title].some((t) => t.toLowerCase().includes(q)),
        );
    };
    const count = () => props.limit ?? 3;
    const rows = () =>
        expanded() || props.query?.trim() ? matching() : matching().slice(0, count());
    return (
        <If when={matching().length}>
            <View style={{ gap: S.md }} onLayout={(e) => width.set(e.bounds.size.width)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                    <Text style={{ flex: 1, fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        {props.title}
                    </Text>
                    <If when={!props.query?.trim() && matching().length > count()}>
                        <Button
                            label={expanded() ? 'Show fewer' : `View all ${matching().length}`}
                            onPress={() => expanded.set(!expanded())}
                        />
                    </If>
                </View>
                <If when={width() > 0}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
                        <Each of={rows()} key={(s: Starter) => s.title}>
                            {(s) => (
                                <Press
                                    onPress={() => props.choose(s())}
                                    accessibilityLabel={`Start with ${s().title}`}
                                    focusVisibleStyle={focusRing()}
                                    hoverStyle={{
                                        backgroundColor: C().hover,
                                        borderColor: C().fg3,
                                    }}
                                    tooltip={tip('Prepare an editable message')}
                                    style={{
                                        width: cardWidth(),
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        borderRadius: R.md,
                                        overflow: 'hidden',
                                        backgroundColor: C().raised,
                                    }}
                                >
                                    <If when={props.preview && samples[s().title] && columns() > 1}>
                                        <Image
                                            src={samples[s().title]!}
                                            style={{
                                                width: '100%',
                                                height: Math.min(z(160), cardWidth() * 0.48),
                                                objectFit: 'cover',
                                            }}
                                        />
                                    </If>
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            padding: S.lg,
                                            gap: S.md,
                                        }}
                                    >
                                        <If
                                            when={
                                                !props.preview ||
                                                !samples[s().title] ||
                                                columns() === 1
                                            }
                                        >
                                            <Text style={{ fontSize: z(22) }}>{s().icon}</Text>
                                        </If>
                                        <View style={{ flex: 1, gap: S.xs }}>
                                            <Text
                                                style={{
                                                    fontSize: T.body,
                                                    fontWeight: '600',
                                                    color: C().fg,
                                                }}
                                            >
                                                {s().title}
                                            </Text>
                                            <Text
                                                style={{
                                                    fontSize: T.ui,
                                                    color: C().fg2,
                                                    lineHeight: z(18),
                                                }}
                                            >
                                                {s().detail}
                                            </Text>
                                        </View>
                                        <Icon name="chevronRight" size={14} color={C().fg2} />
                                    </View>
                                </Press>
                            )}
                        </Each>
                    </View>
                </If>
            </View>
        </If>
    );
}
