// A shell command and what it printed, as a small terminal: the prompt and the command, the output
// in full contrast, how it ended, Copy, and Stop while it runs. `!` commands show as one, with a line
// to type in while they run; a shell call of sedge's shows one when you open its line.
import { Clipboard, effect, type InputRef, signal, Text, untracked, View } from 'nsh';
import { Input } from 'nsh/base';
import { endedAs, shownOutput } from './command-output';
import type { ShellWaiting } from '../../../packages/core/src/shell-input';
import { bindKeys } from './keys';
import { C, R, S, T, z, DANGER, SEDGE_EDGE } from './theme';
import { IconButton, tip } from './ui';

const RED = DANGER;
/** Blocks showing their whole output, by id: a row that scrolls away forgets its own state. */
const whole = signal<Record<string, boolean>>({});

/** A command that ends sooner than this shows no line to type in, unless it asks something. */
const SOON = 700;
const END_OF_INPUT = '\x04';

/**
 * What a running command reads: a line and Return, in dots when it reads a password. It isn't kept:
 * the field is emptied as it's sent.
 */
function InputLine(props: {
    waiting: () => ShellWaiting;
    onType: (text: string) => void;
    /** Whether it may take the cursor when the command asks: not from a message being written. */
    takesCursor: () => boolean;
    /** Where the cursor is, for when the command ends. */
    onCursor: (here: boolean) => void;
}) {
    const text = signal('');
    const focused = signal(false);
    let field: InputRef | undefined;
    const asking = () => props.waiting().asking;
    const hidden = () => props.waiting().hidden;
    // Each time it asks: the status comes again for another question, or when the echo goes off (a
    // hidden field is another field, there a moment later).
    effect(() => {
        if (props.waiting().asking && untracked(props.takesCursor))
            setTimeout(() => field?.focus(), 50);
    });
    const send = () => {
        props.onType(`${text()}\r`);
        text.set('');
    };
    const end = () => {
        // What's typed goes first: a terminal's ^D ends the input only on an empty line.
        props.onType(text() ? `${text()}\r${END_OF_INPUT}` : END_OF_INPUT);
        text.set('');
    };
    bindKeys({ 'ctrl+d': () => focused() && end() }, { when: 'always' });
    const line = (masked: boolean) => (
        <Input
            ref={(r) => (field = r)}
            value={text()}
            masked={masked}
            onChange={({ value }) => text.set(value)}
            onSubmit={send}
            submitBehavior="submit"
            autoCapitalize="none"
            autoCorrect={false}
            onFocus={() => (focused.set(true), props.onCursor(true))}
            onBlur={() => (focused.set(false), props.onCursor(false))}
            accessibilityLabel={masked ? 'Password for the command' : 'Input for the command'}
            placeholder={
                masked
                    ? 'Type the password, then Return: hidden, and the model never sees it'
                    : asking()
                      ? 'Type an answer, then Return'
                      : 'Type input for it, then Return'
            }
            style={{
                flex: 1,
                fontFamily: 'monospace',
                fontSize: T.ui,
                borderWidth: 0,
                paddingHorizontal: 0,
                paddingVertical: z(4),
                backgroundColor: 'transparent',
                color: C().fg,
                placeholderColor: C().fg3,
            }}
        />
    );
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                paddingLeft: S.md,
                paddingRight: S.xs,
                paddingVertical: z(2),
                borderTopWidth: 1,
                borderColor: asking() ? SEDGE_EDGE : C().border,
            }}
        >
            <Text
                style={{
                    fontFamily: 'monospace',
                    fontSize: T.ui,
                    fontWeight: '700',
                    color: asking() ? C().accent : C().fg3,
                }}
            >
                ›
            </Text>
            <If when={hidden()} else={line(false)}>
                {line(true)}
            </If>
            <View tooltip={tip('End its input, as ⌃D does in a terminal')}>
                <Text
                    role="button"
                    accessibilityLabel="End its input"
                    onPress={end}
                    style={{ fontSize: T.meta, color: C().fg3, padding: z(4) }}
                >
                    ⌃D
                </Text>
            </View>
        </View>
    );
}

export function CommandBlock(props: {
    id: string;
    command: () => string;
    output: () => string;
    state: () => 'running' | 'ok' | 'error';
    exitCode?: () => number | undefined;
    stopped?: () => boolean | undefined;
    /** Beside the command, e.g. that the model doesn't see it. */
    note?: () => string | null;
    onStop?: () => void;
    /** While it runs and reads what you type. */
    waiting?: () => ShellWaiting | undefined;
    onType?: (text: string) => void;
    takesCursor?: () => boolean;
    /** It ended with the cursor in its line. */
    onEnded?: () => void;
    /** Whether the output shows; with `onToggle`, a button folds it. */
    open?: () => boolean;
    onToggle?: () => void;
}) {
    const running = () => props.state() === 'running';
    const shown = () => shownOutput(props.output(), !!whole()[props.id]);
    const ended = () =>
        endedAs({
            state: props.state(),
            exitCode: props.exitCode?.(),
            stopped: props.stopped?.(),
        });
    const open = () => props.open?.() ?? true;
    const late = signal(false);
    if (props.onType) setTimeout(() => late.set(true), SOON);
    /** The cursor is in the input line. */
    let cursor = false;
    effect(() => {
        if (running() || !cursor) return;
        cursor = false;
        props.onEnded?.();
    });
    const reads = () => running() && !!props.waiting?.() && (late() || props.waiting()!.asking);
    const mono = () => ({
        fontFamily: 'monospace' as const,
        fontSize: T.ui,
        lineHeight: z(19),
        userSelect: 'text' as const,
    });
    return (
        <View
            style={{
                backgroundColor: C().sunken,
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
                overflow: 'hidden',
            }}
        >
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: S.sm,
                    paddingLeft: S.md,
                    paddingRight: S.xs,
                    paddingVertical: S.xs,
                }}
            >
                <Text style={{ ...mono(), color: C().accent, fontWeight: '700', marginTop: z(3) }}>
                    $
                </Text>
                <Text
                    style={{
                        ...mono(),
                        color: C().fg,
                        fontWeight: '600',
                        flex: 1,
                        minWidth: 0,
                        marginTop: z(3),
                    }}
                >
                    {props.command()}
                </Text>
                <If when={props.note?.()}>
                    <Text style={{ fontSize: T.meta, color: C().fg2, marginTop: z(6) }}>
                        {props.note?.() ?? ''}
                    </Text>
                </If>
                <If when={running() || ended()}>
                    <Text
                        style={{
                            fontSize: T.meta,
                            fontWeight: '600',
                            color: running() ? C().accent : ended() === 'stopped' ? C().fg2 : RED,
                            marginTop: z(6),
                        }}
                    >
                        {running() ? 'running…' : (ended() ?? '')}
                    </Text>
                </If>
                <If when={running() && props.onStop}>
                    <View tooltip={tip('Stop')}>
                        <IconButton name="x" label="Stop the command" onPress={props.onStop!} />
                    </View>
                </If>
                <If when={props.output().trim()}>
                    <View tooltip={tip('Copy the output')}>
                        <IconButton
                            name="copy"
                            label="Copy the output"
                            onPress={() => void Clipboard.writeText(props.output())}
                        />
                    </View>
                </If>
                <If when={props.onToggle}>
                    <View tooltip={tip(open() ? 'Hide the output' : 'Show the output')}>
                        <IconButton
                            name={open() ? 'chevronDown' : 'chevronRight'}
                            label={open() ? 'Hide the output' : 'Show the output'}
                            onPress={props.onToggle!}
                        />
                    </View>
                </If>
            </View>
            <If when={open() && (props.output().trim() || !running())}>
                <View
                    style={{
                        borderTopWidth: 1,
                        borderColor: C().border,
                        paddingHorizontal: S.md,
                        paddingVertical: S.sm,
                        gap: S.xs,
                    }}
                >
                    <If when={shown().hidden > 0}>
                        <Text
                            role="button"
                            onPress={() => whole.set({ ...whole(), [props.id]: true })}
                            style={{ fontSize: T.meta, color: C().accent }}
                        >
                            {`Show ${shown().hidden} earlier line${shown().hidden === 1 ? '' : 's'}`}
                        </Text>
                    </If>
                    <Text style={{ ...mono(), color: shown().text ? C().fg : C().fg2 }}>
                        {shown().text || 'No output'}
                    </Text>
                </View>
            </If>
            <If when={reads()}>
                <InputLine
                    waiting={() => props.waiting!()!}
                    onType={(text) => props.onType!(text)}
                    takesCursor={() => props.takesCursor?.() ?? false}
                    // The line goes as the command ends, and with it the cursor: not told of then.
                    onCursor={(here) => {
                        if (here || running()) cursor = here;
                    }}
                />
            </If>
        </View>
    );
}
