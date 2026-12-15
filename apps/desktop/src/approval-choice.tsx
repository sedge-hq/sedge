// Only three choices. Keep them all in sight and make the two scopes easy to compare.
import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon } from './glyphs';
import { C, R, S, SEDGE_DIM, SEDGE_EDGE, T, z } from './theme';
import { Button, focusRing, tip } from './ui';
import {
    approvals,
    configUnavailable,
    loadConfig,
    selectedApproval,
    setApprovalDefault,
    type Scope,
} from './user-config';

export function ApprovalChoice(props: {
    scope: Scope;
    value: () => string | undefined;
    change: (value: string) => void;
}) {
    const { title, options } = approvals[props.scope];
    return (
        <View
            role="radiogroup"
            accessibilityLabel={title}
            style={{
                flexDirection: 'row',
                alignSelf: 'flex-start',
                gap: z(2),
                padding: z(3),
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().sunken,
            }}
        >
            {options.map((option) => {
                const label = option.value === 'yolo' ? 'Run freely' : option.label;
                const selected = () => props.value() === option.value;
                return (
                    <Press
                        role="radio"
                        accessibilityLabel={title + ' · ' + label}
                        accessibilityHint={option.detail}
                        accessibilityState={{ checked: selected() }}
                        disabled={!props.value()}
                        tooltip={selected() ? undefined : tip(option.detail)}
                        focusVisibleStyle={focusRing()}
                        hoverStyle={selected() ? undefined : { backgroundColor: C().hover }}
                        onPress={() => props.change(option.value)}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: S.xs,
                            width: z(
                                option.value === 'auto' ? 69 : option.value === 'ask' ? 89 : 103,
                            ),
                            height: z(28),
                            paddingHorizontal: S.sm,
                            borderRadius: R.sm,
                            borderWidth: 1,
                            borderColor: selected() ? SEDGE_EDGE : 'transparent',
                            backgroundColor: selected() ? SEDGE_DIM : 'transparent',
                        }}
                    >
                        <If when={selected()}>
                            <Icon name="check" size={13} color={C().fg} />
                        </If>
                        <Text
                            style={{
                                fontSize: T.ui,
                                fontWeight: selected() ? '600' : '500',
                                color: selected() ? C().fg : C().fg2,
                            }}
                        >
                            {label}
                        </Text>
                    </Press>
                );
            })}
        </View>
    );
}

export function ApprovalDefault(props: { scope: Scope }) {
    return (
        <If
            when={configUnavailable()}
            else={
                <ApprovalChoice
                    scope={props.scope}
                    value={() => selectedApproval(props.scope)}
                    change={(value) => setApprovalDefault(props.scope, value)}
                />
            }
        >
            <Button label="Retry loading settings" icon="retry" onPress={() => void loadConfig()} />
        </If>
    );
}

export function ApprovalRows() {
    return (
        <View
            style={{
                gap: S.sm,
                padding: S.md,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().raised,
            }}
        >
            <Text style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}>
                When should sedge ask first?
            </Text>
            {(['chat', 'mode'] as const).map((scope) => {
                const { title, options } = approvals[scope];
                return (
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.sm,
                            flexWrap: 'wrap',
                        }}
                    >
                        <View style={{ minWidth: z(188), flex: 1, gap: z(2) }}>
                            <Text style={{ fontSize: T.ui, fontWeight: '500', color: C().fg }}>
                                {title}
                            </Text>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    lineHeight: z(15),
                                    minHeight: z(30),
                                    color: C().fg2,
                                }}
                            >
                                {options.find((o) => o.value === selectedApproval(scope))?.detail ??
                                    (configUnavailable()
                                        ? 'Couldn’t load your settings.'
                                        : 'Waiting for your settings…')}
                            </Text>
                        </View>
                        <ApprovalDefault scope={scope} />
                    </View>
                );
            })}
        </View>
    );
}
