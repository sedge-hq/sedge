// An app's or a dashboard's icon and colour, picked from everything: any emoji (searched by name,
// your recent ones first) and any colour (a few to start from, or the area, the hue, a hex or the
// eyedropper), with the tile as it will look while you choose. Nothing is saved until Done.
import { signal, Text, View } from 'nsh';
import {
    ColorArea,
    ColorEyeDropper,
    ColorField,
    ColorPicker,
    ColorSlider,
    ColorSwatch,
    EmojiPicker,
} from 'nsh/base';
import { appOf, dashboards, emojiOf, saveDashboard } from './apps';
import { showToast } from './chatmeta';
import { Icon } from './glyphs';
import { Popup } from './popup';
import { prefs, setPref } from './prefs';
import { projectInfo, projectName, setProjectInfo } from './projects';
import { setWorkflowLook, workflowOf } from './screens/workflows';
import { setAppLook } from './screens/app-screen';
import { agents, daemon, failure, refresh } from './store';
import { C, DANGER, R, S, SEDGE, T, z } from './theme';
import { Button, tip } from './ui';

/** Colours to start from: sedge's own, then a spread round the wheel. */
export const LOOK_COLOURS = [
    SEDGE,
    '#39c5cf',
    '#58a6ff',
    '#6e7bf2',
    '#bc8cff',
    '#e86fb4',
    DANGER,
    '#f0883e',
    '#d29922',
    '#8b949e',
    '#2d333b',
] as const;

type Look = { icon?: string; color?: string };
type Target = { kind: 'app' | 'dashboard' | 'project' | 'workflow' | 'agent'; name: string };

export const lookFor = signal<Target | null>(null);
/** Opens the sheet for an app or a dashboard. */
export const chooseLook = (kind: Target['kind'], name: string) => lookFor.set({ kind, name });

const current = (t: Target): Look & { title: string } => {
    if (t.kind === 'agent') {
        const a = agents().find((x) => x.name === t.name);
        return {
            icon: a?.icon ?? undefined,
            color: a?.color ?? undefined,
            title: t.name === 'main' ? 'sedge' : t.name,
        };
    }
    if (t.kind === 'workflow') {
        const w = workflowOf(t.name);
        return { icon: w?.icon, color: w?.color, title: w?.title ?? t.name };
    }
    if (t.kind === 'project') {
        const info = projectInfo(t.name);
        return { icon: info.emoji, color: info.color, title: projectName(t.name) };
    }
    if (t.kind === 'app') {
        const entry = appOf(t.name)?.entry;
        return { icon: entry?.icon, color: entry?.color, title: entry?.title ?? t.name };
    }
    const board = dashboards()[t.name];
    return { icon: board?.icon, color: board?.color, title: board?.title ?? t.name };
};

function save(t: Target, look: Look) {
    if (t.kind === 'project')
        setProjectInfo(t.name, {
            ...('icon' in look ? { emoji: look.icon ?? '' } : {}),
            ...('color' in look ? { color: look.color ?? '' } : {}),
        });
    const done =
        t.kind === 'agent'
            ? saveAgentLook(t.name, look)
            : t.kind === 'workflow'
              ? setWorkflowLook(t.name, look)
              : t.kind === 'project'
                ? Promise.resolve()
                : t.kind === 'app'
                  ? setAppLook(t.name, look)
                  : saveDashboard(t.name, { ...dashboards()[t.name]!, ...look });
    void done.catch((e) => showToast(failure(e)));
    if (look.icon) {
        const recent = [look.icon, ...(prefs().recentEmoji ?? []).filter((e) => e !== look.icon)];
        setPref('recentEmoji', recent.slice(0, 16));
    }
}

/** An agent's emoji and colour, through the daemon (sedge's own too); a cleared one is null. */
async function saveAgentLook(name: string, look: Look) {
    const a = agents().find((x) => x.name === name);
    if (!a) return;
    await daemon.call('SaveAgent', {
        name,
        purpose: a.purpose,
        connections: null,
        ...('icon' in look ? { icon: look.icon ?? null } : {}),
        ...('color' in look ? { color: look.color ?? null } : {}),
    });
    await refresh();
}

const thumb = () => ({
    width: z(14),
    height: z(14),
    borderRadius: R.round(z(14)),
    borderWidth: 2,
    borderColor: '#ffffff',
    boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
});
const hexOf = (formatted: string) => formatted.slice(0, 7).toLowerCase();

function Sheet(props: { target: Target }) {
    const was = current(props.target);
    const icon = signal(emojiOf(was.icon));
    const color = signal(was.color);
    const close = () => lookFor.set(null);
    const done = () => {
        const look: Look = {};
        if (icon() !== emojiOf(was.icon)) look.icon = icon();
        if (color() !== was.color) look.color = color();
        if (Object.keys(look).length) save(props.target, look);
        close();
    };
    return (
        <Popup
            label={`Icon and colour for ${was.title}`}
            onClose={close}
            width={620}
            top={90}
            style={{ padding: S.lg, gap: S.md }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View
                    style={{
                        width: z(56),
                        height: z(56),
                        borderRadius: R.lg,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: color() ?? C().sunken,
                        borderWidth: color() ? 0 : 1,
                        borderColor: C().border,
                        boxShadow: '0 6px 16px rgba(0,0,0,0.22)',
                    }}
                >
                    <If when={icon()} else={<Icon name="panel" size={22} color={C().fg2} />}>
                        <Text
                            style={{
                                fontSize: z(28),
                                lineHeight: z(56),
                                textAlign: 'center',
                            }}
                        >
                            {icon()!}
                        </Text>
                    </If>
                    <If when={icon()}>
                        <View
                            role="button"
                            accessibilityLabel="Clear the icon"
                            tooltip={tip('Clear the icon')}
                            onPress={() => icon.set(undefined)}
                            hoverStyle={{ borderColor: C().fg2 }}
                            style={{
                                position: 'absolute',
                                top: -z(6),
                                right: -z(6),
                                width: z(20),
                                height: z(20),
                                borderRadius: R.round(z(20)),
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: C().raised,
                                borderWidth: 1,
                                borderColor: C().border,
                            }}
                        >
                            <Icon name="x" size={10} color={C().fg2} />
                        </View>
                    </If>
                </View>
                <View style={{ flex: 1, gap: z(2) }}>
                    <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        {was.title}
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        {props.target.kind === 'project'
                            ? 'Any emoji, or a colour for its folder.'
                            : 'Any emoji and any colour. Shown in the sidebar, the tabs and Apps.'}
                    </Text>
                </View>
            </View>
            <View style={{ flexDirection: 'row', gap: S.lg, height: z(330) }}>
                <View style={{ flex: 1, minWidth: 0, gap: S.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text
                            style={{ flex: 1, fontSize: T.meta, fontWeight: '600', color: C().fg3 }}
                        >
                            Icon
                        </Text>
                    </View>
                    <EmojiPicker
                        autoFocus
                        columns={8}
                        emojiVersion="15.1"
                        recent={prefs().recentEmoji ?? []}
                        groupLabels={{ recent: 'Recent' }}
                        placeholder="Search emoji"
                        accessibilityLabel="Emoji"
                        onSelect={({ emoji }) => icon.set(emoji)}
                        onCancel={close}
                        style={{ flex: 1, gap: S.sm }}
                        searchBarStyle={{
                            flexDirection: 'row',
                            height: z(30),
                            paddingHorizontal: S.sm,
                            borderWidth: 1,
                            borderColor: C().border,
                            borderRadius: R.sm,
                            backgroundColor: C().sunken,
                            alignItems: 'center',
                            gap: S.xs,
                        }}
                        searchPrefix={<Icon name="search" size={12} color={C().fg3} />}
                        searchStyle={{ flex: 1, fontSize: T.ui, color: C().fg }}
                        listStyle={{ flex: 1 }}
                        groupStyle={{
                            fontSize: T.meta,
                            fontWeight: '600',
                            color: C().fg3,
                            paddingTop: S.sm,
                            paddingBottom: z(2),
                            backgroundColor: C().raised,
                        }}
                        itemStyle={{
                            flex: 1,
                            height: z(34),
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: R.sm,
                            fontSize: z(22),
                        }}
                        itemClass="hover:bg-muted focus:bg-muted"
                        empty={
                            <Text style={{ fontSize: T.ui, color: C().fg3, padding: S.sm }}>
                                No emoji called that.
                            </Text>
                        }
                    />
                </View>
                <View style={{ width: z(200), gap: S.sm }}>
                    <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                        Colour
                    </Text>
                    <ColorPicker
                        value={color() ?? SEDGE}
                        onChange={({ formatted }) => color.set(hexOf(formatted))}
                    >
                        <View style={{ gap: S.sm }}>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: z(6) }}>
                                <View
                                    role="button"
                                    accessibilityLabel="No colour"
                                    tooltip={tip('No colour')}
                                    onPress={() => color.set(undefined)}
                                    style={{
                                        width: z(26),
                                        height: z(26),
                                        borderRadius: R.sm,
                                        borderWidth: color() ? 1 : 2,
                                        borderColor: color() ? C().border : C().fg,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <Icon name="x" size={11} color={C().fg3} />
                                </View>
                                <Each of={[...LOOK_COLOURS]}>
                                    {(hex) => (
                                        <ColorSwatch
                                            color={hex()}
                                            style={{
                                                width: z(26),
                                                height: z(26),
                                                borderRadius: R.sm,
                                                borderWidth: color() === hex() ? 2 : 0,
                                                borderColor: C().fg,
                                            }}
                                        />
                                    )}
                                </Each>
                            </View>
                            <ColorArea
                                accessibilityLabel="Saturation and brightness"
                                style={{ height: z(130) }}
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
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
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
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                <Button label="Cancel" onPress={close} />
                <Button label="Done" tone="primary" onPress={done} />
            </View>
        </Popup>
    );
}

export function LookSheet() {
    return <If when={lookFor()}>{() => <Sheet target={lookFor()!} />}</If>;
}
