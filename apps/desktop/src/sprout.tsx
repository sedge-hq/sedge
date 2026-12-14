import { Animated, createAnimatedValue, effect, Image, reduceMotion, Text, View } from 'nsh';
import { C, S, SEDGE, T, z } from './theme';

// The three blades of the quadrant-block logo, rooted at y=6. Only the blades move.
// The driver runs on the native side, with no JS timers or list layout on each frame.
const shape = (path: string) =>
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 10"><path fill="${SEDGE}" d="${path}"/></svg>`,
    );
const ROOT = shape('M1 6h6v2H6v2H2V8H1Z');
const BLADES = [
    shape('M0 0h1v4h1v2H0Z'),
    shape('M3 0h1v2H3ZM4 2h1v4H4Z'),
    shape('M6 4h2v2H6ZM8 0h1v4H8Z'),
];

function Blade(props: { src: string; order: number }) {
    const growth = createAnimatedValue(1);
    effect(() => {
        if (reduceMotion()) {
            growth.set(1);
            return;
        }
        const delay = props.order * 0.095;
        const animation = Animated.keyframes(growth, {
            duration: 1540,
            iterations: 'infinite',
            frameRate: 30,
            keyframes: [
                { offset: 0, value: 0.27 },
                { offset: 0.03 + delay, value: 0.27 },
                { offset: 0.28 + delay, value: 1.09 },
                { offset: 0.38 + delay, value: 1 },
                { offset: 0.62 + delay, value: 1 },
                { offset: 0.79 + delay, value: 0.27 },
                { offset: 1, value: 0.27 },
            ],
        });
        void animation.start();
        return () => animation.stop();
    });
    return (
        <Image
            src={props.src}
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                transformOrigin: '50% 60%',
                transform: [{ scaleY: growth }],
            }}
        />
    );
}

export function Sprout(props: { size?: number }) {
    return (
        <View style={{ width: z(props.size ?? 20), height: z(props.size ?? 20), flexShrink: 0 }}>
            <Image src={ROOT} style={{ width: '100%', height: '100%' }} />
            {BLADES.map((src, order) => (
                <Blade src={src} order={order} />
            ))}
        </View>
    );
}

export function Working(props: { label: string }) {
    return (
        <View
            accessibilityLiveRegion="polite"
            style={{
                flexDirection: 'row',
                gap: S.sm,
                alignItems: 'center',
                minHeight: z(28),
                alignSelf: 'flex-start',
            }}
        >
            <Sprout />
            <Text
                style={{
                    fontSize: T.ui,
                    color: C().fg2,
                    flexShrink: 1,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                }}
            >
                {props.label}
            </Text>
        </View>
    );
}
