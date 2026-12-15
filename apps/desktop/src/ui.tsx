// Small pieces every screen uses, on one palette (theme.ts): 8 px grid, 13/14/16 type, quiet
// neutrals, the chosen accent for primary actions and focus.
import { Clipboard, type InputRef, signal, Text, View } from 'nsh';
import { Button as Press, Input } from 'nsh/base';
import { titleBar } from 'nsh/desktop';
import { Icon, type IconName } from './glyphs';
import { actionColor, actionTint, C, R, S, SEDGE, T, z, DANGER } from './theme';
import { key, words } from './prefs';
import { config } from './config';
import { BAR, hasTabStrip, sidebarOpen } from './shell';

export { SEDGE } from './theme';

/** Where the keyboard is, on a button reached with Tab. */
export const focusRing = () => ({ outlineWidth: 2, outlineColor: actionColor(), outlineOffset: 1 });

export function Button(props: {
    label: string;
    onPress: () => void;
    tone?: 'primary' | 'danger' | 'plain';
    disabled?: boolean;
    icon?: IconName;
    /** It opens a menu: a drawn chevron after its label. */
    menu?: boolean;
    /** Shown on hover: for a disabled button, why it can't run. */
    tooltip?: string;
    /** A long label (a question's choice) wraps inside its row instead of running past it. */
    wrap?: boolean;
}) {
    // Read each time: in a row of choices, the picked one's tone moves from button to button.
    const primary = () => props.tone === 'primary';
    const danger = () => props.tone === 'danger';
    return (
        <Press
            disabled={props.disabled}
            tooltip={props.tooltip ? tip(props.tooltip) : undefined}
            onPress={props.onPress}
            hoverStyle={primary() ? undefined : { backgroundColor: C().hover }}
            focusVisibleStyle={focusRing()}
            disabledStyle={{ opacity: 0.45 }}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs + 2,
                ...(props.wrap
                    ? { minHeight: z(28), paddingVertical: S.xs, maxWidth: '100%', flexShrink: 1 }
                    : { height: z(28) }),
                paddingHorizontal: S.md - 2,
                borderRadius: R.sm,
                borderWidth: primary() ? 0 : 1,
                borderColor: C().border,
                backgroundColor: primary() ? actionColor() : 'transparent',
            }}
        >
            <If when={props.icon}>
                <Icon
                    name={props.icon!}
                    size={14}
                    color={primary() ? C().onAccent : danger() ? DANGER : C().fg2}
                />
            </If>
            <Text
                style={{
                    fontSize: T.ui,
                    fontWeight: primary() ? '600' : '400',
                    color: primary() ? C().onAccent : danger() ? DANGER : C().fg,
                    ...(props.wrap ? { flexShrink: 1 } : {}),
                }}
            >
                {props.label}
            </Text>
            <If when={props.menu}>
                <Icon
                    name="chevronDown"
                    size={11}
                    color={primary() ? C().onAccent : danger() ? DANGER : C().fg2}
                />
            </If>
        </Press>
    );
}

/**
 * A row's action in Settings, Accounts and Models (Check for Updates…, Start, Restart, Sign in,
 * Sign out): one size, weight and look everywhere, plain unless it removes something. Disabled
 * only when it truly can't run, with `tooltip` saying why.
 */
export function RowAction(props: {
    label: string;
    onPress: () => void;
    danger?: boolean;
    tone?: 'danger';
    disabled?: boolean;
    tooltip?: string;
    icon?: IconName;
}) {
    return (
        <Button
            label={props.label}
            onPress={props.onPress}
            tone={props.danger || props.tone === 'danger' ? 'danger' : 'plain'}
            disabled={props.disabled}
            tooltip={props.tooltip}
            icon={props.icon}
        />
    );
}

/** A square icon button that shows a hover background, for toolbars and message actions. */
export function IconButton(props: {
    name: IconName;
    onPress: () => void;
    label: string;
    size?: number;
    disabled?: boolean;
    /** On: a mode it turns on and off (pointing at a part of a page). */
    active?: boolean;
}) {
    const hover = signal(false);
    const box = () => z((props.size ?? 14) + 12);
    return (
        <Press
            accessibilityLabel={props.label}
            accessibilityState={props.active === undefined ? undefined : { selected: props.active }}
            disabled={props.disabled}
            onPress={props.onPress}
            // The icon's own colour follows the pointer too, which a style of the button can't do.
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            hoverStyle={{ backgroundColor: C().hover }}
            focusVisibleStyle={focusRing()}
            disabledStyle={{ opacity: 0.4 }}
            style={{
                width: box(),
                height: box(),
                flexShrink: 0,
                borderRadius: R.sm,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: props.active ? C().selected : 'transparent',
            }}
        >
            <Icon
                name={props.name}
                size={props.size ?? 14}
                color={props.active ? actionColor() : hover() ? C().fg : C().fg2}
            />
        </Press>
    );
}

export function Dot(props: { on: boolean; label: string; small?: boolean; warn?: boolean }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <View
                style={{
                    width: z(7),
                    height: z(7),
                    borderRadius: R.round(z(7)),
                    backgroundColor: props.on ? SEDGE : props.warn ? '#d29922' : DANGER,
                }}
            />
            <Text style={{ fontSize: props.small ? T.meta : T.ui, color: C().fg2 }}>
                {props.label}
            </Text>
        </View>
    );
}

/**
 * A screen's top bar. macOS: the window's drag region, the height of the hidden title bar; with
 * the sidebar closed it makes room for the traffic lights and offers the sidebar toggle. Under a
 * system title bar (Windows, Linux): a plain header that always starts with the sidebar toggle (a
 * dev build says so in the window's title there, not in the header).
 */
/**
 * A title you can rename where it is: a press turns it into a field, Return or leaving it saves,
 * Escape puts it back. Without `onRename` it's plain text.
 */
/** The box a renamable title has at rest and while edited, so the text doesn't move between them. */
const sameBox = (height = 20) => ({
    paddingHorizontal: z(4),
    height: z(height),
    borderWidth: 1,
    borderRadius: R.xs,
});

export function EditableTitle(props: {
    title: string;
    onRename?: (title: string) => void;
    /** Shown in place of an empty title. */
    placeholder?: string;
    /** Its line's height, for its text's size (a title's 20, a summary's 16). */
    line?: number;
    style: Record<string, unknown>;
}) {
    const editing = signal(false);
    const text = signal('');
    const finish = (keep: boolean) => {
        if (!editing()) return;
        editing.set(false);
        const next = text().trim();
        if (keep && next && next !== props.title) props.onRename?.(next);
    };
    return (
        <If
            when={editing()}
            else={
                <View
                    role={props.onRename ? 'button' : undefined}
                    accessibilityLabel={props.onRename ? `Rename ${props.title}` : undefined}
                    tooltip={props.onRename ? tip('Click to rename') : undefined}
                    onPress={
                        props.onRename
                            ? () => (text.set(props.title), editing.set(true))
                            : undefined
                    }
                    hoverStyle={props.onRename ? { borderColor: C().border } : undefined}
                    style={{
                        // Plain text when it can't be renamed; the field's box when it can.
                        ...(props.onRename ? sameBox(props.line) : {}),
                        flexShrink: 1,
                        minWidth: 0,
                        justifyContent: 'center',
                        borderColor: 'transparent',
                        cursor: props.onRename ? 'text' : undefined,
                    }}
                >
                    <Text
                        style={{
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                            ...props.style,
                            ...(props.title ? {} : { fontStyle: 'italic' as const }),
                        }}
                    >
                        {props.title || props.placeholder || ''}
                    </Text>
                </View>
            }
        >
            <Input
                autoFocus
                selectTextOnFocus
                value={text()}
                onChange={({ value }) => text.set(value)}
                onSubmit={() => finish(true)}
                onBlur={() => finish(true)}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') finish(false);
                }}
                submitBehavior="blurAndSubmit"
                style={{
                    ...props.style,
                    ...sameBox(props.line),
                    minWidth: z(160),
                    flexShrink: 1,
                    borderColor: actionColor(),
                    backgroundColor: C().bg,
                }}
            />
        </If>
    );
}

export function Header(props: {
    title: string;
    subtitle?: string;
    summary?: string;
    /** An app's or dashboard's emoji, on a tile of its colour, before the title. */
    glyph?: string;
    glyphColor?: string;
    /** The tile's icon while there's no emoji. */
    icon?: IconName;
    /** A press on the tile: change the icon. */
    onGlyph?: () => void;
    /** A press on the title renames it there. */
    onRename?: (title: string) => void;
    /** A press on the summary edits it there (what it's for); shown, when empty, as a prompt to add one. */
    onSummary?: (summary: string) => void;
    /** A back button before everything: to the list this page was opened from. */
    back?: { label: string; onPress: () => void };
    children?: any;
}) {
    return (
        // When the strip is hidden the page header makes room for window controls.
        <View
            desktop={config.hiddenTitleBar ? { windowDrag: true } : undefined}
            style={{
                height: Math.max(BAR, z(40)),
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                paddingRight: S.lg,
                overflow: 'hidden',
                paddingLeft: hasTabStrip()
                    ? S.lg
                    : !config.hiddenTitleBar
                      ? S.sm
                      : sidebarOpen()
                        ? S.xl
                        : titleBar().left + S.sm,
                borderBottomWidth: 1,
                borderColor: C().border,
            }}
        >
            {/* Under a system title bar the sidebar has no top bar of its own: the toggle is here. */}
            <If when={!hasTabStrip() && (!config.hiddenTitleBar || !sidebarOpen())}>
                <View
                    tooltip={tip(
                        `${sidebarOpen() ? 'Hide' : 'Show'} the sidebar (${key('mod+\\')})`,
                    )}
                >
                    <IconButton
                        name="sidebar"
                        label={sidebarOpen() ? 'Hide the sidebar' : 'Show the sidebar'}
                        onPress={() => sidebarOpen.set(!sidebarOpen())}
                    />
                </View>
            </If>
            <If when={props.back}>
                <View style={{ marginLeft: -S.sm }} tooltip={tip(props.back!.label)}>
                    <IconButton
                        name="chevronLeft"
                        label={props.back!.label}
                        onPress={() => props.back!.onPress()}
                    />
                </View>
            </If>
            <If when={props.glyph || props.icon}>
                <View
                    role={props.onGlyph ? 'button' : undefined}
                    accessibilityLabel={props.onGlyph ? 'Change the icon and colour' : undefined}
                    tooltip={props.onGlyph ? tip('Change the icon and colour') : undefined}
                    onPress={props.onGlyph}
                    hoverStyle={props.onGlyph ? { borderColor: C().fg3 } : undefined}
                    style={{
                        width: z(28),
                        height: z(28),
                        borderRadius: R.sm,
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        borderWidth: 1,
                        borderColor: props.glyphColor ? 'transparent' : C().border,
                        backgroundColor: props.glyphColor ?? C().raised,
                    }}
                >
                    <If
                        when={props.glyph}
                        else={<Icon name={props.icon ?? 'panel'} size={14} color={C().fg2} />}
                    >
                        <Text
                            style={{
                                fontSize: z(16),
                                lineHeight: z(26),
                                textAlign: 'center',
                            }}
                        >
                            {props.glyph!}
                        </Text>
                    </If>
                </View>
            </If>
            {/* Title and subtitle stay inside their pane: one line each, truncated; a summary under them. */}
            <View
                style={{
                    flexShrink: 1,
                    minWidth: 0,
                    gap: props.onRename ? 0 : z(1),
                    overflow: 'hidden',
                    // A renamable title's text sits inside its field's box: start the box that much
                    // earlier, so the text keeps the icon's usual gap.
                    marginLeft: props.onRename ? -(z(4) + 1) : 0,
                }}
            >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <EditableTitle
                        title={props.title}
                        onRename={props.onRename}
                        style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}
                    />
                    <If when={props.subtitle}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                color: C().fg3,
                                numberOfLines: 1,
                                textOverflow: 'ellipsis',
                                flexShrink: 2,
                            }}
                        >
                            {props.subtitle!}
                        </Text>
                    </If>
                </View>
                <If
                    when={props.onSummary}
                    else={
                        <If when={props.summary}>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg3,
                                    numberOfLines: 1,
                                    textOverflow: 'ellipsis',
                                    // Under a renamable title's text, which sits inside its field's box.
                                    paddingLeft: props.onRename ? z(4) + 1 : 0,
                                }}
                            >
                                {props.summary!}
                            </Text>
                        </If>
                    }
                >
                    <EditableTitle
                        title={props.summary ?? ''}
                        placeholder="Add a description"
                        line={16}
                        onRename={(t) => props.onSummary!(t)}
                        style={{ fontSize: T.meta, color: C().fg3 }}
                    />
                </If>
            </View>
            <View style={{ flex: 1 }} />
            {props.children}
        </View>
    );
}

export function Card(props: { title?: string; children?: any }) {
    return (
        <View
            style={{
                backgroundColor: C().raised,
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
                padding: S.lg,
                gap: S.sm,
            }}
        >
            <If when={props.title}>
                <Text
                    style={{ fontSize: T.ui, fontWeight: '600', color: C().fg, marginBottom: S.xs }}
                >
                    {props.title!}
                </Text>
            </If>
            {props.children}
        </View>
    );
}

export function Row(props: { label: string; value: string }) {
    return (
        <View style={{ flexDirection: 'row', gap: S.md, minHeight: z(20) }}>
            <Text style={{ fontSize: T.ui, width: z(168), color: C().fg2 }}>{props.label}</Text>
            <Text style={{ fontSize: T.ui, flex: 1, color: C().fg, userSelect: 'text' }}>
                {props.value}
            </Text>
        </View>
    );
}

export function Muted(props: { children: any }) {
    return <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.children}</Text>;
}

/**
 * An empty list or page that says what would fill it and how to start: a line, then examples
 * to try (a message to send, a command to run), each copied when pressed.
 */
export function Empty(props: { title?: string; text?: string; examples?: string[] }) {
    const copied = signal<string | null>(null);
    return (
        <View style={{ gap: S.sm, paddingVertical: S.lg, paddingHorizontal: S.md }}>
            <If when={props.title}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {props.title!}
                </Text>
            </If>
            <If when={props.text}>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.text!}</Text>
            </If>
            <If when={props.examples?.length}>
                <View style={{ gap: z(6), marginTop: z(2) }}>
                    <Each of={props.examples ?? []}>
                        {(example) => (
                            <View
                                role="button"
                                accessibilityLabel={`Copy: ${example()}`}
                                tooltip={tip('Copy')}
                                onPress={() => {
                                    void Clipboard.writeText(example());
                                    copied.set(example());
                                    setTimeout(() => copied.set(null), 1400);
                                }}
                                style={{
                                    alignSelf: 'flex-start',
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: S.sm,
                                    paddingHorizontal: S.sm + 2,
                                    paddingVertical: z(5),
                                    borderRadius: R.sm,
                                    backgroundColor: C().sunken,
                                }}
                            >
                                <Text
                                    style={{
                                        fontSize: z(12),
                                        fontFamily: 'monospace',
                                        color: C().fg,
                                        userSelect: 'text',
                                    }}
                                >
                                    {example()}
                                </Text>
                                <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                    {copied() === example() ? 'Copied' : ''}
                                </Text>
                            </View>
                        )}
                    </Each>
                </View>
            </If>
        </View>
    );
}

const LINE = 20;
const MAX_LINES = 8;

/**
 * A chat composer: one rounded, raised field with the send button inside it at the bottom right.
 * It grows from one line to eight, its border brightens while it has the focus, and `chips`
 * (slash command, model, thinking) sit inside it at the bottom left.
 */
export function Composer(props: {
    value: () => string;
    onChange: (value: string) => void;
    onSend: (text: string) => void;
    placeholder: string;
    disabled?: () => boolean;
    chips?: any;
    onKeyPress?: (key: string) => void;
    /** While a run goes the button is a stop square; Return still sends (the caller queues). */
    busy?: () => boolean;
    onStop?: () => void;
    /** Shown over the field, e.g. "Editing a message · Esc cancels". */
    banner?: () => string | null;
    /** The readable column the field lines up with. */
    maxWidth?: number;
    /** The quiet key hint beside the chips, where it says what keys do now (default: none, or queue while busy). */
    hint?: () => string;
    /** Where to put the caret (a restored draft's), and where the user leaves it. */
    caretTo?: () => number | null;
    onCaret?: (at: number, end: number) => void;
    /** A paste: the app inserts text itself (long text can become an attachment) and takes files. */
    onPaste?: (e: {
        text: string;
        files: File[];
        uris: string[];
        tooLarge: Array<{ name: string; size: number }>;
    }) => void;
    /** Shown inside the box above the text (attachment chips). */
    above?: any;
    /** Files dropped on the box: their bytes where NSH read them, and their `file:` URLs. */
    onDrop?: (e: DropEvent) => void;
    /** Sendable with no text (attachments). */
    canSend?: () => boolean;
    /** The text field, to put the cursor in it. */
    field?: (ref: InputRef) => void;
}) {
    // Files dropped on the conversation above don't arrive (NSH's scroll view doesn't report
    // them), so the box says it takes them, and lights up while one is dragged over it.
    const focused = signal(false);
    /** A file is being dragged over the box: it says it takes it. */
    const dragging = signal(false);
    const height = signal(LINE);
    const empty = () => (!props.value().trim() && !props.canSend?.()) || !!props.disabled?.();
    // Return sends and the arrow button says so: the hint is only for keys that do something else.
    const hint = () =>
        props.hint?.() ?? (props.busy?.() ? `${words.enter} queue · ${key('escape')} stops` : '');
    const send = () => {
        if (!empty()) props.onSend(props.value());
    };
    return (
        <View
            style={{
                paddingHorizontal: S.xl,
                paddingBottom: S.lg,
                paddingTop: S.sm,
                alignItems: 'center',
            }}
            onFileDragEnter={() => props.onDrop && dragging.set(true)}
            onFileDragLeave={() => dragging.set(false)}
            onFileDrop={(e) => (dragging.set(false), props.onDrop?.(e))}
        >
            <View
                style={{
                    width: '100%',
                    maxWidth: props.maxWidth ?? 9999,
                    backgroundColor: C().raised,
                    borderWidth: 1,
                    borderColor: dragging() || focused() ? actionTint(0.6) : C().border,
                    borderStyle: dragging() ? 'dashed' : 'solid',
                    borderRadius: R.lg,
                    paddingHorizontal: S.md + 2,
                    paddingTop: S.md,
                    paddingBottom: S.sm + 2,
                    gap: S.sm,
                    boxShadow: focused()
                        ? `0 0 0 3px ${actionTint(0.16)}, 0 4px 16px rgba(0,0,0,0.16)`
                        : '0 4px 16px rgba(0,0,0,0.12)',
                }}
            >
                <If when={props.banner?.()}>
                    <Text style={{ fontSize: T.meta, color: actionColor() }}>
                        {props.banner?.() ?? ''}
                    </Text>
                </If>
                {props.above}
                <Input
                    ref={(r) => props.field?.(r)}
                    accessibilityLabel="Message"
                    multiline
                    value={props.value()}
                    onChange={({ value }) => props.onChange(value)}
                    onSubmit={() => send()}
                    onFocus={() => focused.set(true)}
                    onBlur={() => focused.set(false)}
                    onKeyPress={({ key }) => props.onKeyPress?.(key)}
                    selectedRange={
                        props.caretTo?.() != null ? { start: props.caretTo!()! } : undefined
                    }
                    onSelectionChange={({ start, end }) => props.onCaret?.(start, end)}
                    pasteBehavior={props.onPaste ? 'report' : 'insert'}
                    pasteMaxSize={25 * 1024 * 1024}
                    onPaste={
                        props.onPaste
                            ? (e) =>
                                  props.onPaste!({
                                      text: e.text,
                                      files: e.files,
                                      uris: e.uris,
                                      tooLarge: e.tooLarge.map((f) => ({
                                          name: f.name,
                                          size: f.size,
                                      })),
                                  })
                            : undefined
                    }
                    onContentSizeChange={({ size }) =>
                        height.set(
                            Math.min(
                                z(LINE) * MAX_LINES,
                                Math.max(z(LINE), Math.ceil(size.height)),
                            ),
                        )
                    }
                    submitBehavior="submit"
                    scrollbar={false}
                    placeholder={props.placeholder}
                    style={{
                        height: Math.max(height(), z(LINE)),
                        fontSize: T.body,
                        lineHeight: z(LINE),
                        padding: 0,
                        borderWidth: 0,
                        backgroundColor: 'transparent',
                        color: C().fg,
                        placeholderColor: C().fg3,
                        caretColor: actionColor(),
                    }}
                />
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        minHeight: z(28),
                    }}
                >
                    <View
                        style={{
                            flex: 1,
                            minWidth: 0,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.xs + 2,
                            flexWrap: 'wrap',
                        }}
                    >
                        {props.chips}
                        <If when={(focused() || props.busy?.()) && !!hint()}>
                            <Text
                                style={{
                                    fontSize: z(11),
                                    color: C().fg3,
                                    marginLeft: S.xs,
                                    numberOfLines: 1,
                                    flexShrink: 1,
                                }}
                            >
                                {hint()}
                            </Text>
                        </If>
                    </View>
                    <If
                        when={props.busy?.()}
                        else={
                            <View
                                role="button"
                                accessibilityLabel="Send"
                                onPress={send}
                                style={{
                                    width: z(28),
                                    height: z(28),
                                    borderRadius: R.round(z(28)),
                                    flexShrink: 0,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    backgroundColor: empty() ? C().selected : actionColor(),
                                }}
                            >
                                <Text
                                    style={{
                                        color: empty() ? C().fg3 : C().onAccent,
                                        fontSize: z(15),
                                        fontWeight: '700',
                                        lineHeight: z(17),
                                    }}
                                >
                                    ↑
                                </Text>
                            </View>
                        }
                    >
                        <View
                            role="button"
                            accessibilityLabel="Stop"
                            onPress={() => props.onStop?.()}
                            style={{
                                width: z(28),
                                height: z(28),
                                borderRadius: R.round(z(28)),
                                flexShrink: 0,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: C().fg,
                            }}
                        >
                            <View
                                style={{
                                    width: z(9),
                                    height: z(9),
                                    borderRadius: R.xs,
                                    backgroundColor: C().bg,
                                }}
                            />
                        </View>
                    </If>
                </View>
            </View>
        </View>
    );
}

/** A small rounded chip for the composer's left side (a picker opens on press). */
export type DropEvent = {
    uris: string[];
    files: Array<{
        file: File | null;
        name: string;
        type: string;
        size: number;
        status: 'read' | 'tooLarge';
    }>;
};

/** A file or a part of a page that went with a message: a label with an icon, not a button. */
export function Tag(props: { label: string; icon: IconName }) {
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs + 2,
                height: z(30),
                paddingHorizontal: S.sm + 2,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().raised,
            }}
        >
            <Icon name={props.icon} size={14} color={C().fg2} />
            <Text
                style={{
                    fontSize: T.ui,
                    color: C().fg,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                    maxWidth: z(220),
                }}
            >
                {props.label}
            </Text>
        </View>
    );
}

export function Chip(props: {
    label: string;
    onPress: () => void;
    icon?: IconName;
    active?: boolean;
    round?: boolean;
    quiet?: boolean;
    accessibilityLabel?: string;
}) {
    const hover = signal(false);
    return (
        <View
            role="button"
            accessibilityLabel={props.accessibilityLabel ?? (props.label || undefined)}
            focusVisibleStyle={focusRing()}
            onPress={props.onPress}
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: S.xs,
                height: z(props.quiet ? 28 : 24),
                maxWidth: z(194),
                flexShrink: 0,
                borderRadius: R.round(z(24)),
                ...(props.round
                    ? { width: z(props.quiet ? 28 : 24), paddingHorizontal: 0 }
                    : { paddingHorizontal: S.sm + 1 }),
                backgroundColor: props.active
                    ? actionTint(0.16)
                    : hover()
                      ? C().hover
                      : 'transparent',
                borderWidth: 1,
                borderColor: props.active
                    ? actionTint(0.6)
                    : props.quiet
                      ? 'transparent'
                      : C().border,
            }}
        >
            <If when={props.icon}>
                <Icon
                    name={props.icon!}
                    size={props.quiet && props.round ? 17 : 12}
                    color={props.active ? actionColor() : C().fg2}
                />
            </If>
            <If when={props.label}>
                <Text
                    style={{
                        fontSize: T.meta,
                        lineHeight: z(14),
                        flexShrink: 1,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                        color: props.active ? C().fg : C().fg2,
                    }}
                >
                    {props.label}
                </Text>
            </If>
        </View>
    );
}

/**
 * A tooltip's look. NSH's `tooltip` prop places the element (after ~0.5 s, above the view, kept
 * in the window) but draws it as given, so it needs its own opaque, bordered surface.
 */
export function tip(text: string) {
    // The demo window can open under a stationary pointer. Keep the manual
    // free of accidental tooltips without moving anyone's mouse.
    if (config.screenshots) return undefined;
    return (
        <View
            style={{
                maxWidth: z(320),
                paddingHorizontal: S.sm,
                paddingVertical: S.xs + 2,
                borderRadius: R.sm,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().tooltip,
                boxShadow: '0 4px 12px rgba(0,0,0,0.22)',
            }}
        >
            <Text style={{ fontSize: T.meta, lineHeight: z(16), color: C().fg }}>{text}</Text>
        </View>
    );
}

export const time = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** DEV: a dev build runs its own sedge; the badge says so. */
export function DevBadge() {
    return (
        <>
            <If when={config.dev && !config.screenshots}>
                <View
                    tooltip={tip('Development build: it runs its own sedge, not yours')}
                    style={{
                        marginLeft: z(6),
                        paddingHorizontal: z(4),
                        height: z(14),
                        borderRadius: R.xs,
                        justifyContent: 'center',
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Text
                        style={{
                            fontSize: z(9),
                            fontWeight: '600',
                            letterSpacing: 0.4,
                            color: C().fg3,
                        }}
                    >
                        DEV
                    </Text>
                </View>
            </If>
        </>
    );
}

/**
 * First messages to pick from: quiet chips (plain text, a hairline border, one height, sentence
 * case in the body font) that wrap from the middle with one even gap. Pressing one puts it in the
 * composer.
 */
/**
 * Things to try, each put in the composer when pressed: pills in a centered row, or `stacked`,
 * one under another and left-aligned, for a narrow panel where they wrap.
 */
export function Suggestions(props: {
    items: string[];
    onPick: (text: string) => void;
    stacked?: boolean;
}) {
    return (
        <View
            style={
                props.stacked
                    ? { gap: S.xs, alignSelf: 'stretch' }
                    : {
                          flexDirection: 'row',
                          flexWrap: 'wrap',
                          justifyContent: 'center',
                          gap: S.sm,
                          maxWidth: z(560),
                      }
            }
        >
            <Each of={props.items}>
                {(item) => (
                    <View
                        role="button"
                        accessibilityLabel={`Write: ${item()}`}
                        onPress={() => props.onPick(item())}
                        hoverStyle={{ backgroundColor: C().hover }}
                        style={
                            props.stacked
                                ? {
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: S.sm,
                                      paddingHorizontal: S.sm + 2,
                                      paddingVertical: S.xs + 2,
                                      borderRadius: R.sm,
                                      borderWidth: 1,
                                      borderColor: C().border,
                                  }
                                : {
                                      height: z(30),
                                      justifyContent: 'center',
                                      paddingHorizontal: S.md,
                                      borderRadius: R.round(z(30)),
                                      borderWidth: 1,
                                      borderColor: C().border,
                                  }
                        }
                    >
                        <Text
                            style={{
                                fontSize: props.stacked ? T.meta : T.ui,
                                color: C().fg2,
                                flexShrink: 1,
                            }}
                        >
                            {item()}
                        </Text>
                    </View>
                )}
            </Each>
        </View>
    );
}
