// The fields a chat shows when a tool asks for text. The hidden one is for a secret (a bot token, a password, a key):
// packages/core secret-input.ts. What is typed goes to the tool that asked, and from there to the
// keychain; it isn't kept here or shown again, and the model never sees it.
import { signal, View } from 'nsh';
import { Input } from 'nsh/base';
import { C, R, S, T, z } from './theme';
import { Button } from './ui';

export function SecretField(props: {
    optional?: boolean | undefined;
    onAnswer: (value: string | null) => void;
}) {
    const value = signal('');
    const ready = () => props.optional || value().trim() !== '';
    const save = () => ready() && props.onAnswer(value());
    return (
        <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
            <Input
                autoFocus
                masked
                value={value()}
                onChange={({ value: typed }) => value.set(typed)}
                onSubmit={save}
                submitBehavior="submit"
                placeholder={props.optional ? 'Leave it empty to skip' : 'Paste it here'}
                style={{
                    flex: 1,
                    fontSize: T.ui,
                    paddingHorizontal: S.sm + 2,
                    height: z(32),
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    backgroundColor: C().sunken,
                    color: C().fg,
                    placeholderColor: C().fg3,
                }}
            />
            <Button label="Save" tone="primary" disabled={!ready()} onPress={save} />
            <Button label="Cancel" onPress={() => props.onAnswer(null)} />
        </View>
    );
}

/**
 * What a chat shows when a tool asks for text (pi's `input` and `editor` dialogs, such as a
 * question's "Type something."): Return sends, ⇧Return starts a new line. Cancel tells the tool
 * no, which most take as going back a step.
 */
export function TextField(props: {
    placeholder?: string | undefined;
    prefill?: string | undefined;
    onAnswer: (value: string | null) => void;
}) {
    const value = signal(props.prefill ?? '');
    const ready = () => value().trim() !== '';
    const send = () => ready() && props.onAnswer(value());
    return (
        <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-end' }}>
            <Input
                autoFocus
                multiline
                value={value()}
                onChange={({ value: typed }) => value.set(typed)}
                onSubmit={send}
                placeholder={props.placeholder || 'Type your answer'}
                style={{
                    flex: 1,
                    fontSize: T.ui,
                    paddingHorizontal: S.sm + 2,
                    paddingVertical: S.xs + 2,
                    minHeight: z(32),
                    maxHeight: z(200),
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    backgroundColor: C().sunken,
                    color: C().fg,
                    placeholderColor: C().fg3,
                }}
            />
            <Button label="Send" tone="primary" disabled={!ready()} onPress={send} />
            <Button label="Cancel" onPress={() => props.onAnswer(null)} />
        </View>
    );
}
