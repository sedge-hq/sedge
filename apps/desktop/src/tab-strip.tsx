// The same tabs, pins and shortcuts as the sidebar. Only mount the tabs that fit.
// The native menu still reaches every tab when the window is narrow.
import { computed, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Menu, titleBar } from 'nsh/desktop';
import { config } from './config';
import { Icon } from './glyphs';
import { inPinned, orderedTabs, tabDot, tabEmoji, tabIcon, tabMenu, tabTitle } from './open-tabs';
import { key } from './prefs';
import { BAR, sidebarOpen } from './shell';
import { visibleTabs } from './tab-list';
import { activate, activeTab, closeTab, type Tab } from './tabs';
import { C, R, S, T, z } from './theme';
import { focusRing, IconButton, tip } from './ui';

function StripTab(props: { tab: () => Tab }) {
    const tab = props.tab;
    const current = () => activeTab() === tab().id;
    const hovered = signal(false);
    const title = () => tabTitle(tab());
    const dot = () => tabDot(tab());
    const emoji = () => tabEmoji(tab());
    return (
        <View
            onContextMenu={(e) => void Menu.popup(tabMenu(tab()), e.pagePosition)}
            onMouseEnter={() => hovered.set(true)}
            onMouseLeave={() => hovered.set(false)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                flex: 1,
                minWidth: 0,
                maxWidth: z(214),
                height: z(32),
                borderRadius: R.sm,
                paddingRight: S.xs,
                backgroundColor: current() ? C().selected : hovered() ? C().hover : 'transparent',
            }}
            tooltip={tip([title(), dot()?.label].filter(Boolean).join(' · '))}
        >
            <Press
                accessibilityLabel={title()}
                accessibilityState={{ selected: current() }}
                onPress={() => activate(tab().id)}
                focusVisibleStyle={focusRing()}
                style={{
                    flex: 1,
                    gap: S.sm,
                    paddingLeft: S.sm,
                    height: '100%',
                    borderRadius: R.sm,
                    flexDirection: 'row',
                    alignItems: 'center',
                    minWidth: 0,
                }}
            >
                <If
                    when={!!emoji()}
                    else={
                        <Icon
                            name={tabIcon(tab())}
                            size={14}
                            color={current() ? C().fg : C().fg2}
                        />
                    }
                >
                    <Text style={{ fontSize: T.body }}>{emoji() ?? ''}</Text>
                </If>
                <Text
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        color: current() ? C().fg : C().fg2,
                        fontWeight: current() ? '600' : '400',
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {title()}
                </Text>
                <If when={!!dot()}>
                    <View
                        style={{
                            height: z(6),
                            width: z(6),
                            borderRadius: R.round(z(6)),
                            backgroundColor: dot()?.color,
                        }}
                    />
                </If>
            </Press>
            <View style={{ width: z(24), alignItems: 'center' }}>
                <If
                    when={hovered() || current()}
                    else={
                        <If when={inPinned(tab())}>
                            <Icon name="pin" size={12} color={C().fg2} />
                        </If>
                    }
                >
                    <IconButton
                        name="x"
                        size={12}
                        label={`Close ${title()}`}
                        onPress={() => closeTab(tab().id)}
                    />
                </If>
            </View>
        </View>
    );
}

export function TabStrip(props: { newTab: () => void }) {
    const width = signal(0);
    const toggle = () => !config.hiddenTitleBar || !sidebarOpen();
    const left = () => (config.hiddenTitleBar && !sidebarOpen() ? titleBar().left + S.sm : S.sm);
    const all = computed(orderedTabs);
    const slots = () =>
        Math.max(1, Math.floor((width() - left() - z(toggle() ? 118 : 88)) / z(148)));
    const visible = computed(() => visibleTabs(all(), activeTab(), slots()));
    const menu = () =>
        void Menu.popup(
            all().map((t) => ({
                label: tabTitle(t),
                checked: t.id === activeTab(),
                onSelect: () => activate(t.id),
            })),
        );
    return (
        <View
            onLayout={(e) => width.set(e.bounds.size.width)}
            desktop={config.hiddenTitleBar ? { windowDrag: true } : undefined}
            style={{
                height: Math.max(BAR, z(40)),
                paddingLeft: left(),
                paddingRight: S.sm,
                gap: S.xs,
                borderBottomWidth: 1,
                borderColor: C().border,
                flexDirection: 'row',
                alignItems: 'center',
                flexShrink: 0,
            }}
        >
            <If when={toggle()}>
                <IconButton
                    name="sidebar"
                    label={sidebarOpen() ? 'Hide the sidebar' : 'Show the sidebar'}
                    onPress={() => sidebarOpen.set(!sidebarOpen())}
                />
            </If>
            <Each of={visible()} key={(t: Tab) => t.id}>
                {(tab) => <StripTab tab={tab} />}
            </Each>
            <If when={visible().length < all().length}>
                <View tooltip={tip(`All ${all().length} tabs`)}>
                    <IconButton name="chevronDown" label="All open tabs" onPress={menu} />
                </View>
            </If>
            <View tooltip={tip(`New tab (${key('mod+t')})`)}>
                <IconButton name="plus" label="New tab" onPress={props.newTab} />
            </View>
        </View>
    );
}
