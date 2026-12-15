// Channels: where you and sedge talk, and how each is doing (Connections), New and Remove
// (Disconnect) (connect-form.tsx) and a channel's invite (Invite). Signals have their own screen
// (signals.tsx), which shares the empty state, Reload and the cards of a missing kind from here.
import { Scroll, signal, View } from 'nsh';
import { connections, daemon, refreshSettings, type ConnectionInfo } from '../store';
import { Button, Card, Dot, Header, Muted, Row } from '../ui';
import { connectorStatus } from '../official-kinds';
import { kindChooser, remove } from './connect-form';

function ChannelCard(props: { c: () => ConnectionInfo }) {
    const c = props.c;
    const invite = signal('');
    return (
        <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}>
                    <Dot
                        on={connectorStatus(c()) === 'Connected'}
                        label={`${c().name} · ${c().kind}`}
                    />
                </View>
                <Button
                    label="New invitation"
                    onPress={() =>
                        void daemon.call<string>('Invite', { name: c().name }).then(
                            (url) => invite.set(url),
                            (e) => invite.set(String(e)),
                        )
                    }
                />
                <Button label="Remove" tone="danger" onPress={() => void remove(c())} />
            </View>
            <Row label="status" value={c().status} />
            <Row
                label="handled by"
                value={c().agent && c().agent !== 'main' ? c().agent! : 'sedge'}
            />
            <If when={invite()}>
                <Row label="invite" value={invite()} />
            </If>
        </Card>
    );
}

/** Connections of a missing kind (UnknownCards). */
export const unknown = () => connections().filter((c) => c.type === 'unknown');

/**
 * Connections whose kind isn't installed any more, so nothing says whether they're channels or
 * signals: both screens list them (as the `channels` and `signals` tools do), to see why and remove.
 */
export function UnknownCards() {
    return (
        <Each of={unknown()} key={(c: ConnectionInfo) => c.name}>
            {(c) => (
                <Card>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                            <Dot on={false} label={`${c().name} · ${c().kind}`} />
                        </View>
                        <Button label="Remove" tone="danger" onPress={() => void remove(c())} />
                    </View>
                    <Row label="status" value={c().status} />
                </Card>
            )}
        </Each>
    );
}

/** Looks again for the installed kinds (packages, and yours in ~/.sedge/kinds). */
export function ReloadKinds() {
    return (
        <Button
            label="Reload"
            onPress={() => void daemon.call('ReloadKinds').then(refreshSettings)}
        />
    );
}

/** A screen with nothing on it yet: what would be here, and a button to add the first. */
export function NoneYet(props: {
    title: string;
    text: string;
    action: string;
    onAction: () => void;
}) {
    return (
        <Card title={props.title}>
            <Muted>{props.text}</Muted>
            <View style={{ flexDirection: 'row' }}>
                <Button label={props.action} tone="primary" onPress={props.onAction} />
            </View>
        </Card>
    );
}

export function Channels() {
    void refreshSettings();
    const channels = () => connections().filter((c) => c.type === 'channel');
    return (
        <View style={{ flex: 1 }}>
            <Header title="Channels">
                <ReloadKinds />
                <Button label="New channel" onPress={() => kindChooser.set('channel')} />
            </Header>
            <Scroll style={{ flex: 1 }}>
                <View style={{ padding: 12, gap: 12 }}>
                    <If when={channels().length + unknown().length === 0}>
                        <NoneYet
                            title="No channels yet"
                            text="A channel is where you and sedge talk, like Telegram or Slack."
                            action="New channel"
                            onAction={() => kindChooser.set('channel')}
                        />
                    </If>
                    <Each of={channels()} key={(c: ConnectionInfo) => c.name}>
                        {(c) => <ChannelCard c={c} />}
                    </Each>
                    <UnknownCards />
                </View>
            </Scroll>
        </View>
    );
}
