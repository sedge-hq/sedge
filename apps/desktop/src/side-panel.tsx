import { signal, View } from 'nsh';
import { holding } from './drag';
import { panelWidth } from './panel-width';
import { prefs, setPref } from './prefs';
import { C, SEDGE, z, zoom } from './theme';
import { tip } from './ui';

/**
 * A panel on the right of a screen (Ask sedge beside an app, a dashboard or a workflow) that you
 * resize by dragging its left edge. Each kind (`id`) keeps its width, in the app's preferences.
 */
export function SidePanel(props: {
    id: string;
    width: number;
    full?: boolean;
    hidden?: boolean;
    maxWidth?: number;
    children: any;
}) {
    const dragging = signal<number | null>(null);
    const hovered = signal(false);
    const saved = () => prefs().panelWidths?.[props.id] ?? props.width;
    const width = () => dragging() ?? saved();
    let start = 0;
    const handle = holding({
        grant: () => {
            start = saved();
            dragging.set(start);
        },
        move: (dx) => dragging.set(panelWidth(start, dx, zoom())),
        release: (dx) => {
            const end = panelWidth(start, dx, zoom());
            dragging.set(null);
            setPref('panelWidths', { ...prefs().panelWidths, [props.id]: end });
        },
    });
    return (
        <View
            testID={props.full ? undefined : `panel:${props.id}`}
            style={
                props.full
                    ? { flex: 1, flexDirection: 'column', display: props.hidden ? 'none' : 'flex' }
                    : {
                          width: z(width()),
                          maxWidth: props.maxWidth ?? '100%',
                          height: '100%',
                          flexShrink: 0,
                          borderLeftWidth: 1,
                          borderColor: C().border,
                      }
            }
        >
            {props.children}
            {/* The edge to drag: wider than the line it shows, so it's easy to catch. */}
            <If when={!props.full}>
                <View
                    testID={`panel-edge:${props.id}`}
                    {...handle.panHandlers}
                    tooltip={tip('Drag to resize')}
                    onMouseEnter={() => hovered.set(true)}
                    onMouseLeave={() => hovered.set(false)}
                    style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: -z(4),
                        width: z(8),
                        cursor: 'ew-resize',
                        alignItems: 'center',
                    }}
                >
                    <If when={hovered() || dragging() !== null}>
                        <View style={{ width: 2, height: '100%', backgroundColor: SEDGE }} />
                    </If>
                </View>
            </If>
        </View>
    );
}
