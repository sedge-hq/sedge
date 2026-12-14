// Native web views own navigation, scroll positions and unfinished edits. Keep the
// same page as it moves between a chat preview and a full tab. Each tile is distinct.
import { computed, effect, signal, View } from 'nsh';
import { appPage, pageApp, pageDashboard } from './apps';
import { AppScreen } from './screens/app-screen';
import { DashboardScreen } from './screens/dashboard';
import { screen } from './shell';
import { front } from './sessions';
import { sessionOf, tabs } from './tabs';
import { SidePanel } from './side-panel';

function AppTab(props: { page: string; active: () => boolean; beside: () => boolean }) {
    const name = pageApp(props.page);
    // Restoring tabs should never launch every saved app at startup.
    const visited = signal(false);
    effect(() => {
        if (props.active()) visited.set(true);
    });
    return (
        <If when={visited()}>
            {/* Keep a real viewport. WKWebView can come back blank after display:none
                or visibility:hidden. Park it just outside the clipped workspace. */}
            <View
                accessibilityElementsHidden={!props.active()}
                style={
                    props.beside()
                        ? { maxWidth: '65%', height: '100%' }
                        : {
                              position: 'absolute',
                              left: props.active() ? 0 : '100%',
                              width: '100%',
                              top: 0,
                              bottom: 0,
                              pointerEvents: props.active() ? 'auto' : 'none',
                          }
                }
            >
                {name ? (
                    <SidePanel id="chat-app" width={560} full={!props.beside()}>
                        <AppScreen name={name} active={props.active} beside={props.beside} />
                    </SidePanel>
                ) : (
                    <DashboardScreen name={pageDashboard(props.page)!} active={props.active} />
                )}
            </View>
        </If>
    );
}

export function AppTabs() {
    const preview = computed(() => {
        const made = screen() === 'chat' && front().beside();
        return made && made.kind === 'app' ? appPage(made.name) : null;
    });
    const pages = computed(() => {
        const keep = new Set<string>();
        for (const tab of tabs()) {
            if (tab.page && (pageApp(tab.page) || pageDashboard(tab.page))) keep.add(tab.page);
            if (!tab.page) {
                const made = sessionOf(tab)?.beside();
                if (made?.kind === 'app') keep.add(appPage(made.name));
            }
        }
        return [...keep];
    });
    return (
        <Each of={pages()} key={(page: string) => page}>
            {(page) => (
                <AppTab
                    page={page()}
                    active={() => page() === screen() || page() === preview()}
                    beside={() => page() === preview()}
                />
            )}
        </Each>
    );
}
