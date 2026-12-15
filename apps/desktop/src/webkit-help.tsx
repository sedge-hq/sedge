import { Text, View } from 'nsh';
import { config } from './config';
import { openExternal, run } from './run';
import { C, S, T } from './theme';
import { Button } from './ui';
import { linuxSetup, webKitProblem, webKitSupport } from './webkit';

export const webKit = webKitSupport(config.os, run);

export function WebKitHelp() {
    return (
        <View
            style={{
                flex: 1,
                padding: S.sm,
                alignItems: 'center',
                justifyContent: 'center',
                gap: S.sm,
            }}
        >
            <Text style={{ fontSize: T.body, color: C().fg }}>{webKitProblem}</Text>
            <View
                style={{
                    flexDirection: 'row',
                    gap: S.sm,
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                }}
            >
                <Button
                    label="Linux setup"
                    tone="primary"
                    onPress={() => void openExternal(linuxSetup)}
                />
                <Button label="Try again" onPress={() => void webKit.check(true)} />
            </View>
        </View>
    );
}
