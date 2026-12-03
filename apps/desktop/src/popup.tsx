// The one popup every sheet, picker and confirmation shows in: a card over the dimmed window, on
// NSH's Dialog. The dialog keeps the keyboard inside it, gives the focus back when it closes, and
// tells screen readers what it is; the look is ours.
import { windowSize, type ViewStyle } from 'nsh';
import { Dialog } from 'nsh/base';
import { bindKeys } from './keys';
import { C, z } from './theme';

export function Popup(props: {
    /** What screen readers call it: its title. */
    label: string;
    onClose: () => void;
    width: number;
    /** Points from the window's top; centred without it. */
    top?: number;
    /** Never taller than this (nor than the window has room for). */
    maxHeight?: number;
    /** The least room kept below it. */
    bottom?: number;
    /** A press beside it closes it. Off for a form, so a stray click doesn't lose what's typed. */
    backdropCloses?: boolean;
    style?: ViewStyle;
    children: any;
}) {
    // Escape closes this popup and nothing under it (a chat's Escape stops its run).
    bindKeys({ escape: () => props.onClose() }, { when: 'always' });
    const top = () => (props.top === undefined ? z(40) : z(props.top));
    // Placed from the window's size, not by auto margins: the first time one opens, the dialog is laid
    // out for another size for a frame, and the card jumped sideways.
    const left = () => Math.max(0, (windowSize().width - z(props.width)) / 2);
    const room = () => Math.max(z(160), windowSize().height - top() - z(props.bottom ?? 40));
    return (
        <Dialog
            animation="none"
            accessibilityLabel={props.label}
            closeOnBackdropPress={props.backdropCloses ?? true}
            onOpenChange={({ open }) => !open && props.onClose()}
            backdropStyle={{
                backgroundColor: 'rgba(0,0,0,0.3)',
                width: windowSize().width,
                height: windowSize().height,
            }}
            style={{
                width: z(props.width),
                maxHeight: Math.min(room(), z(props.maxHeight ?? 10_000)),
                marginLeft: left(),
                marginRight: 'auto',
                marginTop: props.top === undefined ? 'auto' : top(),
                marginBottom: 'auto',
                borderRadius: z(14),
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().raised,
                boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                ...props.style,
            }}
        >
            {props.children}
        </Dialog>
    );
}
