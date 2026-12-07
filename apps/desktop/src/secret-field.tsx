// The hidden field a chat shows when a tool asks for a secret (a bot token, a password, a key):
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
