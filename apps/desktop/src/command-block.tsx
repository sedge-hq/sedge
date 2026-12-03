// A shell command and what it printed, as a small terminal: the prompt and the command, the output
// in full contrast, how it ended, Copy, and Stop while it runs. `!` commands show as one; a shell
// call of sedge's shows one when you open its line.
import { Clipboard, signal, Text, View } from 'nsh';
import { endedAs, shownOutput } from './command-output';
import { C, R, S, SEDGE, T, z } from './theme';
import { IconButton, tip } from './ui';

const RED = '#e5534b';
/** Blocks showing their whole output, by id: a row that scrolls away forgets its own state. */
const whole = signal<Record<string, boolean>>({});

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
                <Text style={{ ...mono(), color: SEDGE, fontWeight: '700', marginTop: z(3) }}>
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
                            color: running() ? SEDGE : ended() === 'stopped' ? C().fg2 : RED,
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
                            style={{ fontSize: T.meta, color: SEDGE }}
                        >
                            {`Show ${shown().hidden} earlier line${shown().hidden === 1 ? '' : 's'}`}
                        </Text>
                    </If>
                    <Text style={{ ...mono(), color: shown().text ? C().fg : C().fg2 }}>
                        {shown().text || 'No output'}
                    </Text>
                </View>
            </If>
        </View>
    );
}
