import { computed, effect, signal, Text, View } from 'nsh';
import type { PiSession } from './pi';
import { enterMode, key, words } from './prefs';
import { elapsed, turnStatus } from './turn';
import { Working } from './sprout';
import { Button } from './ui';
import { C, S, T, z } from './theme';

const hint = () => {
    const [enter, alt] = enterMode() === 'steer' ? ['steer', 'queue'] : ['queue', 'steer'];
    return `${words.enter} ${enter} · ${key('mod+enter')} ${alt} · ${key('escape')} stops`;
};

/** Outside the scrolling transcript, including when the last reply is already readable. */
export function TurnStatus(props: {
    session: PiSession;
    maxWidth?: number;
    showQuestion: (id: string) => void;
}) {
    const status = computed(() => turnStatus(props.session.items(), props.session.stage()));
    const now = signal(Date.now());
    const wide = signal(false);
    effect(() => {
        const timer = setInterval(() => now.set(Date.now()), 1000);
        return () => clearInterval(timer);
    });
    return (
        <View style={{ paddingHorizontal: S.xl, alignItems: 'center' }}>
            <View
                onLayout={(e) => wide.set(e.bounds.size.width >= z(540))}
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    width: '100%',
                    maxWidth: props.maxWidth,
                    minHeight: z(30),
                }}
            >
                <If
                    when={!!status().question}
                    else={
                        <>
                            <View style={{ flexShrink: 1 }}>
                                <Working label={status().label} />
                            </View>
                            <Text style={{ color: C().fg3, fontSize: T.meta }}>
                                {elapsed(props.session.startedAt(), now())}
                            </Text>
                        </>
                    }
                >
                    <Button
                        label={status().label}
                        icon="chat"
                        onPress={() => props.showQuestion(status().question!)}
                    />
                </If>
                <View style={{ flex: 1 }} />
                <If when={wide()}>
                    <Text style={{ color: C().fg2, fontSize: T.meta, numberOfLines: 1 }}>
                        {hint()}
                    </Text>
                </If>
            </View>
        </View>
    );
}
