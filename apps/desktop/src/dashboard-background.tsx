// What's behind a dashboard's tiles (`background` in its entry): a fill of one of sedge's quiet
// colours or gradients, a pattern over it, or a picture you picked. The fill and the picture stay
// where they are as the board scrolls; the pattern scrolls with it, on the tiles' own grid.
import fs from 'fs/promises';
import { Canvas, colorScheme, Image, Picker, Scroll, signal, Text, View } from 'nsh';
import {
    ColorArea,
    ColorEyeDropper,
    ColorField,
    ColorPicker,
    ColorSlider,
    ColorSwatch,
} from 'nsh/base';
import { Icon } from './glyphs';
import { base64 } from './attachments';
import { config } from './config';
import { joinFor } from './paths';
import { Popup } from './popup';
import { Segmented } from './screens/settings';
import { C, DANGER, R, S, SEDGE, SEDGE_DIM, T, z } from './theme';
import {
    darkInkOn,
    gradientCss,
    isGradient,
    isHex,
    type OwnGradient,
    type Place,
} from './backdrop-css';
import { BACKDROP_COLORS, BACKDROP_GRADIENTS, BACKDROP_INK } from './tokens';
import { Button, IconButton, Muted, tip } from './ui';

export type Fill =
    | keyof typeof BACKDROP_COLORS
    | keyof typeof BACKDROP_GRADIENTS
    | `#${string}`
    | OwnGradient;

/** A colour of the user's own, as `#rrggbb`. */
export const isOwn = (fill: Fill | undefined): fill is `#${string}` => isHex(fill);

export type Pattern = 'grid' | 'dots' | 'lines';
export interface Background {
    fill?: Fill;
    pattern?: Pattern;
    picture?: string;
}

const join = joinFor(config.os);

/** Where the pictures you pick are kept: the app's own folder, copied in, so moving yours is fine. */
const pictures = () => join(config.appData, 'backgrounds');

const TYPES: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    heic: 'image/heic',
};
const typeOf = (file: string) => TYPES[file.split('.').pop()!.toLowerCase()] ?? 'image/png';

/** Pictures read so far, as data: URIs, by file name. */
const read = signal<Record<string, string>>({});
const reading = new Set<string>();
const pictureOf = (file: string) => {
    if (!read()[file] && !reading.has(file)) {
        reading.add(file);
        void fs
            .readFile(join(pictures(), file))
            .then((bytes) =>
                read.set({
                    ...read(),
                    [file]: `data:${typeOf(file)};base64,${base64(bytes as unknown as Uint8Array)}`,
                }),
            )
            .catch(() => undefined)
            .finally(() => reading.delete(file));
    }
    return read()[file];
};

/** Asks for a picture and keeps a copy for `dashboard`; its file name, or undefined if none. */
export async function choosePicture(dashboard: string): Promise<string | undefined> {
    const [picked] = await Picker.pickFiles({
        multiple: false,
        filters: [{ name: 'Pictures', extensions: Object.keys(TYPES) }],
        maxSize: 20 * 1024 * 1024,
    });
    if (!picked) return undefined;
    if (picked.status !== 'read' || !picked.file)
        throw new Error(`${picked.name} is over 20 MB: pick a smaller picture.`);
    const ext = picked.name.split('.').pop()!.toLowerCase();
    if (!TYPES[ext]) throw new Error(`${picked.name} isn't a picture sedge can show.`);
    const file = `${dashboard}-${Date.now()}.${ext}`;
    await fs.mkdir(pictures(), { recursive: true });
    await fs.writeFile(join(pictures(), file), await picked.file.bytes());
    return file;
}

const mode = () => (colorScheme() === 'dark' ? 'dark' : 'light');

/** The fill's style: a colour, or a gradient over the app's background. */
export const fillStyle = (fill: Fill | undefined) =>
    !fill
        ? {}
        : isGradient(fill)
          ? { backgroundColor: fill.stops[0], backgroundImage: gradientCss(fill) }
          : isOwn(fill)
            ? { backgroundColor: fill }
            : fill in BACKDROP_COLORS
              ? { backgroundColor: BACKDROP_COLORS[fill as keyof typeof BACKDROP_COLORS][mode()] }
              : {
                    backgroundImage:
                        BACKDROP_GRADIENTS[fill as keyof typeof BACKDROP_GRADIENTS][mode()],
                };

/** Behind the board, filling it: the picture, or the fill. Stays put while the board scrolls. */
export function Backdrop(props: { background: () => Background | undefined }) {
    const picture = () => {
        const file = props.background()?.picture;
        return file ? pictureOf(file) : undefined;
    };
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                ...fillStyle(props.background()?.fill),
            }}
        >
            <If when={picture()}>
                <Image
                    src={picture()!}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
            </If>
        </View>
    );
}

/** The pattern's ink: sedge's for its own fills, and dark or light enough to read on yours. */
export const inkFor = (fill: Fill | undefined) => {
    const own = isGradient(fill) ? fill.stops : isOwn(fill) ? [fill] : undefined;
    if (!own) return BACKDROP_INK[mode()];
    return darkInkOn(own) ? BACKDROP_INK.light : BACKDROP_INK.dark;
};

/**
 * The pattern, on the board's own grid: lines between its cells, a dot where four cells meet, or
 * diagonal lines. `lines(n)` is where the nth line between columns or rows falls.
 */
export function PatternLayer(props: {
    pattern: () => Pattern | undefined;
    ink: () => string;
    columns: number;
    rows: () => number;
    column: (n: number) => number;
    row: (n: number) => number;
}) {
    return (
        <If when={props.pattern()}>
            <Canvas
                style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                draw={(cx, size) => {
                    const ink = props.ink();
                    const pattern = props.pattern();
                    cx.clearRect(0, 0, size.width, size.height);
                    if (pattern === 'lines') {
                        cx.strokeStyle = ink;
                        cx.lineWidth = 1;
                        cx.beginPath();
                        for (let x = -size.height; x < size.width; x += 18) {
                            cx.moveTo(x, size.height);
                            cx.lineTo(x + size.height, 0);
                        }
                        cx.stroke();
                        return;
                    }
                    const xs = Array.from({ length: props.columns + 1 }, (_, i) => props.column(i));
                    // Down to the bottom of what's shown, however few rows the tiles take.
                    const step = props.row(1) - props.row(0);
                    const rows = Math.max(
                        props.rows(),
                        step > 0 ? Math.ceil((size.height - props.row(0)) / step) : 0,
                    );
                    const ys = Array.from({ length: rows + 1 }, (_, i) => props.row(i));
                    if (pattern === 'grid') {
                        cx.strokeStyle = ink;
                        cx.lineWidth = 1;
                        cx.beginPath();
                        for (const x of xs) {
                            cx.moveTo(x, 0);
                            cx.lineTo(x, size.height);
                        }
                        for (const y of ys) {
                            cx.moveTo(0, y);
                            cx.lineTo(size.width, y);
                        }
                        cx.stroke();
                    } else {
                        cx.fillStyle = ink;
                        for (const x of xs)
                            for (const y of ys) {
                                cx.beginPath();
                                cx.arc(x, y, 1.4, 0, Math.PI * 2);
                                cx.fill();
                            }
                    }
                }}
            />
        </If>
    );
}

/** The Custom swatch before you've picked one: every hue. */
const RAINBOW = `conic-gradient(from 0deg, ${DANGER}, #d29922, ${SEDGE}, #39c5cf, #539bf5, #b083f0, ${DANGER})`;
/** A picker's thumb: a ring that shows on any colour. */
const thumb = () => ({
    width: z(14),
    height: z(14),
    borderRadius: R.round(z(14)),
    borderWidth: 2,
    borderColor: '#ffffff',
    boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
});
/** What the picker writes, as `#rrggbb`: it may add alpha or use capitals. */
const hexOf = (formatted: string) => formatted.slice(0, 7).toLowerCase() as `#${string}`;

type Kind = 'solid' | OwnGradient['kind'];

/** Where a gradient runs, by its angle (0 is upwards), drawn as the arrow it goes along. */
const DIRECTIONS: Array<[number, string]> = [
    [0, '↑'],
    [45, '↗'],
    [90, '→'],
    [135, '↘'],
    [180, '↓'],
    [225, '↙'],
    [270, '←'],
    [315, '↖'],
];
/** A radial or conic gradient's centre, as the grid of nine you pick it from. */
const PLACES: Place[][] = [
    ['top left', 'top', 'top right'],
    ['left', 'center', 'right'],
    ['bottom left', 'bottom', 'bottom right'],
];

/** One of a few choices, as a small square button; the chosen one is outlined in green. */
function Choice(props: { on: () => boolean; label: string; onPress: () => void; children: any }) {
    return (
        <View
            role="button"
            accessibilityLabel={props.label}
            accessibilityState={{ selected: props.on() }}
            onPress={props.onPress}
            hoverStyle={{ backgroundColor: C().hover }}
            style={{
                width: z(24),
                height: z(24),
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: R.sm,
                borderWidth: 1,
                borderColor: props.on() ? SEDGE : C().border,
                backgroundColor: props.on() ? SEDGE_DIM : 'transparent',
            }}
        >
            {props.children}
        </View>
    );
}

const FILLS: Array<[Fill | undefined, string]> = [
    [undefined, 'Plain'],
    ['sage', 'Sage'],
    ['sky', 'Sky'],
    ['sand', 'Sand'],
    ['rose', 'Rose'],
    ['violet', 'Violet'],
    ['slate', 'Slate'],
    ['dawn', 'Dawn'],
    ['dusk', 'Dusk'],
    ['aurora', 'Aurora'],
    ['ocean', 'Ocean'],
];

/**
 * Choosing a dashboard's background: a fill, a pattern over it, or a picture of yours. Each pick
 * shows on the dashboard behind at once (`onChange` saves it).
 */
export function BackgroundPopup(props: {
    dashboard: string;
    background: () => Background | undefined;
    onChange: (next: Background) => void;
    onClose: () => void;
}) {
    const current = () => props.background() ?? {};
    const set = (change: Partial<Background>) => {
        const next: Background = { ...current(), ...change };
        for (const key of Object.keys(next) as Array<keyof Background>)
            if (next[key] === undefined) delete next[key];
        props.onChange(next);
    };
    const problem = signal('');
    // Your own fill: open when the dashboard has one. A colour, or a gradient of two to four, kept
    // as you drag (and saved when you let go); switching kinds keeps both.
    const own = current().fill;
    const picking = signal(isOwn(own) || isGradient(own));
    const solid = signal<`#${string}`>(isOwn(own) ? own : '#26324a');
    const gradient = signal<OwnGradient>(
        isGradient(own) ? own : { kind: 'linear', stops: ['#26324a', '#3d2440'], angle: 135 },
    );
    const kind = signal<Kind>(isGradient(own) ? own.kind : 'solid');
    const stop = signal(0);
    const ownFill = (): Fill =>
        kind() === 'solid' ? solid() : { ...gradient(), kind: kind() as OwnGradient['kind'] };
    const commit = () => set({ fill: ownFill(), picture: undefined });
    const shaped = (change: Partial<OwnGradient>) => gradient.set({ ...gradient(), ...change });
    /** The colour the picker changes: the solid one, or the gradient's selected stop. */
    const editing = () =>
        kind() === 'solid' ? solid() : (gradient().stops[stop()] ?? gradient().stops[0]!);
    const edit = (hex: `#${string}`) =>
        kind() === 'solid'
            ? solid.set(hex)
            : shaped({ stops: gradient().stops.map((c, i) => (i === stop() ? hex : c)) });
    const isMine = () => isOwn(current().fill) || isGradient(current().fill);
    return (
        <Popup
            label="Dashboard background"
            onClose={props.onClose}
            width={420}
            top={48}
            style={{ padding: S.lg, gap: S.md }}
        >
            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>Background</Text>
            {/* Taller than the window has room for with a gradient open: it scrolls, Done stays. */}
            <Scroll style={{ flexShrink: 1 }}>
                <View style={{ gap: S.md }}>
                    <Muted>Fill</Muted>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                        <Each of={FILLS} key={(f: [Fill | undefined, string]) => f[1]}>
                            {(f) => {
                                const on = () =>
                                    current().fill === f()[0] &&
                                    (f()[0] !== undefined || !current().picture);
                                return (
                                    <View
                                        role="button"
                                        accessibilityLabel={f()[1]}
                                        tooltip={tip(f()[1])}
                                        onPress={() => set({ fill: f()[0], picture: undefined })}
                                        style={{ alignItems: 'center', gap: z(4) }}
                                    >
                                        <View
                                            style={{
                                                width: z(52),
                                                height: z(36),
                                                borderRadius: R.sm,
                                                borderWidth: on() ? 2 : 1,
                                                borderColor: on() ? SEDGE : C().border,
                                                backgroundColor: C().bg,
                                                ...fillStyle(f()[0]),
                                            }}
                                        />
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: on() ? C().fg : C().fg2,
                                            }}
                                        >
                                            {f()[1]}
                                        </Text>
                                    </View>
                                );
                            }}
                        </Each>
                        {/* Your own: what you're making, else a rainbow until you make one. */}
                        <View
                            role="button"
                            accessibilityLabel="Custom"
                            tooltip={tip('A colour or a gradient of your own')}
                            onPress={() => {
                                picking.set(true);
                                commit();
                            }}
                            style={{ alignItems: 'center', gap: z(4) }}
                        >
                            <View
                                style={{
                                    width: z(52),
                                    height: z(36),
                                    borderRadius: R.sm,
                                    borderWidth: isMine() ? 2 : 1,
                                    borderColor: isMine() ? SEDGE : C().border,
                                    ...(picking()
                                        ? fillStyle(ownFill())
                                        : { backgroundImage: RAINBOW }),
                                }}
                            />
                            <Text style={{ fontSize: T.meta, color: isMine() ? C().fg : C().fg2 }}>
                                Custom
                            </Text>
                        </View>
                    </View>
                    <If when={picking()}>
                        <View
                            style={{
                                gap: S.sm,
                                padding: S.sm,
                                borderRadius: R.md,
                                backgroundColor: C().sunken,
                            }}
                        >
                            <Segmented
                                options={[
                                    ['solid', 'Solid'],
                                    ['linear', 'Linear'],
                                    ['radial', 'Radial'],
                                    ['conic', 'Conic'],
                                ]}
                                value={kind}
                                onChange={(k) => {
                                    kind.set(k as Kind);
                                    stop.set(0);
                                    commit();
                                }}
                            />
                            <If when={kind() !== 'solid'}>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                    }}
                                >
                                    <Text
                                        style={{ fontSize: T.meta, color: C().fg2, width: z(64) }}
                                    >
                                        Colours
                                    </Text>
                                    <Each
                                        of={gradient().stops.map((_, i) => i)}
                                        key={(i: number) => String(i)}
                                    >
                                        {(i) => (
                                            <View
                                                role="button"
                                                accessibilityLabel={`Colour ${i() + 1}: ${gradient().stops[i()]}`}
                                                onPress={() => stop.set(i())}
                                                style={{
                                                    width: z(26),
                                                    height: z(26),
                                                    borderRadius: R.round(z(26)),
                                                    borderWidth: 2,
                                                    borderColor:
                                                        stop() === i() ? SEDGE : C().border,
                                                    backgroundColor: gradient().stops[i()],
                                                }}
                                            />
                                        )}
                                    </Each>
                                    <If when={gradient().stops.length < 4}>
                                        <IconButton
                                            name="plus"
                                            label="Add a colour"
                                            onPress={() => {
                                                const stops = gradient().stops;
                                                shaped({
                                                    stops: [...stops, stops[stops.length - 1]!],
                                                });
                                                stop.set(stops.length);
                                                commit();
                                            }}
                                        />
                                    </If>
                                    <If when={gradient().stops.length > 2}>
                                        <IconButton
                                            name="x"
                                            label="Remove this colour"
                                            onPress={() => {
                                                shaped({
                                                    stops: gradient().stops.filter(
                                                        (_, i) => i !== stop(),
                                                    ),
                                                });
                                                stop.set(Math.max(0, stop() - 1));
                                                commit();
                                            }}
                                        />
                                    </If>
                                </View>
                                <If when={kind() !== 'radial'}>
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: S.xs,
                                        }}
                                    >
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: C().fg2,
                                                width: z(64),
                                            }}
                                        >
                                            Direction
                                        </Text>
                                        <Each
                                            of={DIRECTIONS}
                                            key={(d: [number, string]) => String(d[0])}
                                        >
                                            {(d) => (
                                                <Choice
                                                    on={() => (gradient().angle ?? 180) === d()[0]}
                                                    label={`${d()[0]}°`}
                                                    onPress={() => (
                                                        shaped({ angle: d()[0] }),
                                                        commit()
                                                    )}
                                                >
                                                    <Text style={{ fontSize: T.ui, color: C().fg }}>
                                                        {d()[1]}
                                                    </Text>
                                                </Choice>
                                            )}
                                        </Each>
                                    </View>
                                </If>
                                <If when={kind() !== 'linear'}>
                                    <View style={{ flexDirection: 'row', gap: S.sm }}>
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: C().fg2,
                                                width: z(64),
                                            }}
                                        >
                                            Centre
                                        </Text>
                                        <View style={{ gap: z(3) }}>
                                            <Each of={PLACES} key={(row: Place[]) => row.join()}>
                                                {(row) => (
                                                    <View
                                                        style={{ flexDirection: 'row', gap: z(3) }}
                                                    >
                                                        <Each of={row()} key={(p: Place) => p}>
                                                            {(p) => (
                                                                <Choice
                                                                    on={() =>
                                                                        (gradient().at ??
                                                                            'center') === p()
                                                                    }
                                                                    label={p()}
                                                                    onPress={() => (
                                                                        shaped({ at: p() }),
                                                                        commit()
                                                                    )}
                                                                >
                                                                    <View
                                                                        style={{
                                                                            width: z(6),
                                                                            height: z(6),
                                                                            borderRadius: R.round(
                                                                                z(6),
                                                                            ),
                                                                            backgroundColor:
                                                                                C().fg2,
                                                                        }}
                                                                    />
                                                                </Choice>
                                                            )}
                                                        </Each>
                                                    </View>
                                                )}
                                            </Each>
                                        </View>
                                    </View>
                                </If>
                            </If>
                            <ColorPicker
                                value={editing()}
                                onChange={({ formatted }) => edit(hexOf(formatted))}
                                onChangeEnd={({ formatted }) => (edit(hexOf(formatted)), commit())}
                            >
                                <View style={{ gap: S.sm }}>
                                    <ColorArea
                                        accessibilityLabel="Saturation and brightness"
                                        style={{ height: z(120) }}
                                        panelStyle={{ borderRadius: R.sm }}
                                        thumbStyle={thumb()}
                                    />
                                    <ColorSlider
                                        channel="hue"
                                        accessibilityLabel="Hue"
                                        style={{
                                            height: z(18),
                                            justifyContent: 'center',
                                            paddingHorizontal: z(8),
                                        }}
                                        trackStyle={{ height: z(10), borderRadius: R.round(z(10)) }}
                                        thumbStyle={thumb()}
                                    />
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: S.sm,
                                        }}
                                    >
                                        <ColorSwatch
                                            style={{
                                                width: z(28),
                                                height: z(28),
                                                borderRadius: R.sm,
                                                borderWidth: 1,
                                                borderColor: C().border,
                                            }}
                                        />
                                        <ColorField
                                            class="text-foreground font-mono"
                                            accessibilityLabel="Colour, as hex"
                                            style={{
                                                flex: 1,
                                                paddingHorizontal: S.sm,
                                                paddingVertical: z(6),
                                                borderWidth: 1,
                                                borderColor: C().border,
                                                borderRadius: R.sm,
                                                backgroundColor: C().sunken,
                                            }}
                                        />
                                        <ColorEyeDropper
                                            accessibilityLabel="Pick a colour on the screen"
                                            tooltip={tip('Pick a colour on the screen')}
                                            style={{
                                                width: z(30),
                                                height: z(30),
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                borderRadius: R.sm,
                                                borderWidth: 1,
                                                borderColor: C().border,
                                            }}
                                            hoverStyle={{ backgroundColor: C().hover }}
                                        >
                                            <Icon name="pipette" size={14} />
                                        </ColorEyeDropper>
                                    </View>
                                </View>
                            </ColorPicker>
                        </View>
                    </If>
                    <Muted>Pattern</Muted>
                    <Segmented
                        options={[
                            ['none', 'None'],
                            ['grid', 'Grid'],
                            ['dots', 'Dots'],
                            ['lines', 'Lines'],
                        ]}
                        value={() => current().pattern ?? 'none'}
                        onChange={(v) =>
                            set({ pattern: v === 'none' ? undefined : (v as Pattern) })
                        }
                    />
                    <Muted>Picture</Muted>
                    <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
                        <Button
                            label={current().picture ? 'Choose another' : 'Choose a picture'}
                            icon="image"
                            onPress={() =>
                                void choosePicture(props.dashboard)
                                    .then((file) => {
                                        problem.set('');
                                        if (file) set({ picture: file, fill: undefined });
                                    })
                                    .catch((e: Error) => problem.set(e.message))
                            }
                        />
                        <If when={current().picture}>
                            <Button label="Remove" onPress={() => set({ picture: undefined })} />
                        </If>
                    </View>
                    <If when={problem()}>
                        <Text style={{ fontSize: T.meta, color: DANGER }}>{problem()}</Text>
                    </If>
                </View>
            </Scroll>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Button label="Done" tone="primary" onPress={props.onClose} />
            </View>
        </Popup>
    );
}
