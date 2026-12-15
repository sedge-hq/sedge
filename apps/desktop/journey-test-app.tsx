// Exercise the real tab bar, setup and extension review without opening a chat process,
// contacting a registry or writing any preferences.
import { mount, signal, Text, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { accountSheet, AccountSheet, addServiceAccount } from './src/accounts';
import { Connectors, connectorsTab } from './src/screens/connectors';
import { connectForm, ConnectForm } from './src/screens/connect-form';
import { accountProviders, kinds } from './src/store';
import { ApprovalChoice } from './src/approval-choice';
import { Onboarding, onboardingStep } from './src/onboarding';
import { askNewAgent, NewAgentSheet } from './src/screens/new-agent';
import { AddServerSheet, McpCard } from './src/screens/mcp';
import { ExtensionSetup, SetupOffer } from './src/screens/extension-setup';
import { Extensions, searchFor } from './src/screens/extensions';
import { screen, selectedThread } from './src/shell';
import { ModelPicker } from './src/modelpicker';
import { TabStrip } from './src/tab-strip';
import { openChatTab, setOpener } from './src/tabs';
import { Button } from './src/ui';
import { Chat } from './src/screens/chat';
import { front } from './src/sessions';

const registeredGitHub = {
    name: 'github',
    title: 'GitHub',
    clientId: 'public-test-id',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scopes: [] as string[],
};
const google = {
    name: 'google',
    title: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scopes: ['openid', 'email'],
    googleExchange: 'testing' as const,
};
const server = signal('');
const removed = signal(false);
const page = signal<
    | 'tabs'
    | 'directory'
    | 'server'
    | 'welcome'
    | 'chat'
    | 'draft'
    | 'extensions'
    | 'setup'
    | 'offer'
    | 'books'
    | 'approvals'
>('tabs');
const draft = signal('');
const chat = signal('ask');
const unattended = signal('ask');
const agent = (name: string) => {
    selectedThread.set('agent:' + name);
    screen.set('conversations');
};
function Journey() {
    return (
        <View style={{ flex: 1 }}>
            <If when={page() === 'tabs'}>
                <TabStrip
                    newTab={() => {
                        setOpener(async () => {});
                        void openChatTab('garden', undefined, true);
                    }}
                />
                <Button
                    label="Send a new request"
                    onPress={() =>
                        front().items.set([
                            {
                                kind: 'user',
                                text: '[Context: the app "Garden" (garden) is open]\n\nMake a planting plan',
                                at: 1,
                                id: 'plant',
                            },
                        ])
                    }
                />
                <Button
                    label="Name this chat"
                    onPress={() => front().sessionName.set('Spring garden')}
                />
                <Text>{screen() === 'conversations' ? selectedThread() : screen()}</Text>
                <Button label="Talk to Taylor" onPress={() => agent('Taylor')} />
                <Button label="Talk to Robin" onPress={() => agent('Robin')} />
                <Button label="Add a helper" onPress={() => askNewAgent()} />
                <NewAgentSheet />
                <View style={{ flexDirection: 'row' }}>
                    <Button
                        label="Find a signal"
                        onPress={() => {
                            kinds.set([
                                {
                                    name: 'system',
                                    type: 'signal',
                                    origin: '@sedge-hq/local',
                                    summary: 'This computer',
                                    fields: [
                                        {
                                            name: 'events',
                                            optional: true,
                                            secret: false,
                                            choices: [
                                                'Low battery',
                                                'App changes',
                                                'Network changes',
                                            ],
                                            description: 'Watch one event or combine alerts.',
                                        },
                                        {
                                            name: 'apps',
                                            optional: true,
                                            secret: false,
                                            input: 'list',
                                            description: 'Apps to watch',
                                        },
                                        {
                                            name: 'battery',
                                            optional: true,
                                            secret: false,
                                            input: 'number',
                                            description: 'Battery percentage',
                                        },
                                        {
                                            name: 'network',
                                            optional: true,
                                            secret: false,
                                            input: 'flag',
                                            description: 'Follow network changes',
                                        },
                                    ],
                                },
                                {
                                    name: 'weather',
                                    origin: '@sedge-hq/web',
                                    summary: 'Weather forecast',
                                    type: 'signal',
                                    fields: [
                                        {
                                            name: 'location',
                                            description: 'A town’s latitude and longitude',
                                            secret: false,
                                            optional: false,
                                        },
                                        {
                                            name: 'hours',
                                            description: 'Hours ahead',
                                            secret: false,
                                            optional: true,
                                            input: 'number',
                                        },
                                    ],
                                },
                            ]);
                            connectorsTab.set('Signals');
                            screen.set('connectors');
                            page.set('directory');
                        }}
                    />
                    <Button label="Set up server" onPress={() => page.set('server')} />
                </View>
                <Button
                    label="Blank chat"
                    onPress={() => {
                        const chat = front();
                        chat.state.set('ready');
                        chat.model.set('sample/Quick');
                        chat.models.set([
                            { provider: 'sample', id: 'Quick', name: 'Quick', reasoning: true },
                        ]);
                        chat.thinking.set('medium');
                        chat.chatMode.set('free');
                        page.set('chat');
                    }}
                />
                <Button
                    label="Streaming"
                    onPress={() => {
                        const chat = front();
                        chat.items.set([
                            { kind: 'user', id: 'ask', text: 'Make me a tracker', at: 1 },
                            {
                                kind: 'assistant',
                                id: 'a',
                                text: 'I’ll fix the overlap.',
                                thinking: '',
                                done: false,
                                at: 2,
                            },
                        ]);
                        chat.state.set('ready');
                        chat.model.set('sample/Quick');
                        chat.startedAt.set(Date.now());
                        chat.busy.set(true);
                        page.set('chat');
                    }}
                />
                <Button
                    label="Activity"
                    onPress={() => {
                        front().items.set([
                            { kind: 'user', id: 'ask', text: 'Make me a tracker', at: 1 },
                            {
                                kind: 'tool',
                                id: 'first',
                                name: 'read',
                                args: '{"path":"notes.md"}',
                                output: 'Read this on demand',
                                state: 'ok',
                                at: 2,
                            },
                            {
                                kind: 'tool',
                                id: 'next',
                                name: 'manual',
                                args: '{"query":"apps"}',
                                output: 'App guide',
                                state: 'ok',
                                at: 3,
                            },
                            {
                                kind: 'assistant',
                                id: 'a',
                                text: 'Ready to use',
                                thinking: '',
                                done: true,
                                at: 4,
                            },
                        ]);
                        page.set('chat');
                    }}
                />
                <Button label="Open apps" onPress={() => screen.set('apps')} />
                <Button
                    label="Connect GitHub"
                    onPress={() => {
                        accountProviders.set([registeredGitHub]);
                        addServiceAccount('github');
                    }}
                />
                <Button
                    label="Connect Google"
                    onPress={() => {
                        accountProviders.set([google]);
                        kinds.set([
                            {
                                name: 'mailbox',
                                type: 'signal',
                                summary: 'Mail',
                                origin: 'fixture',
                                fields: [
                                    {
                                        name: 'account',
                                        secret: false,
                                        optional: false,
                                        description: 'Google mail',
                                        account: [
                                            {
                                                ...google,
                                                scopes: [
                                                    ...google.scopes,
                                                    'https://mail.google.com/',
                                                ],
                                            },
                                        ],
                                    },
                                ],
                            },
                        ]);
                        addServiceAccount('google');
                    }}
                />
                <Button
                    label="Show one-time code"
                    onPress={() =>
                        accountSheet.set({
                            at: 'waiting',
                            id: 'example',
                            found: { provider: registeredGitHub, usedBy: [] },
                            name: 'github',
                            url: 'https://github.com/login/device',
                            userCode: 'ABCD-1234',
                        })
                    }
                />
                <If when={!!accountSheet()}>
                    <AccountSheet />
                </If>
                <Button label="Choose permissions" onPress={() => page.set('approvals')} />
                <Button
                    label="First run"
                    onPress={() => {
                        onboardingStep.set(0);
                        page.set('welcome');
                    }}
                />
                <Button
                    label="Reading list"
                    onPress={() => {
                        const chat = front();
                        chat.state.set('ready');
                        chat.commands.set([]);
                        chat.extensionTools.set([
                            {
                                name: 'due_dates',
                                description: 'List the next book returns.',
                                active: true,
                                source: 'npm:reader',
                            },
                            { name: 'renew', active: false, source: 'npm:reader' },
                            { name: 'edit', active: true, source: 'npm:other' },
                        ]);
                        page.set('books');
                    }}
                />
                <Button
                    label="Loaded extension"
                    onPress={() => {
                        const chat = front();
                        chat.state.set('ready');
                        chat.commands.set([
                            {
                                name: 'chrome',
                                description: '/chrome onboard, /chrome authorize, /chrome doctor',
                                source: 'extension',
                                sourceInfo: {
                                    scope: 'user',
                                    source: 'npm:pi-chrome',
                                    origin: 'package',
                                },
                            },
                            {
                                name: 'other',
                                description: '/other login',
                                source: 'extension',
                                sourceInfo: {
                                    scope: 'project',
                                    source: 'npm:pi-chrome',
                                    origin: 'package',
                                },
                            },
                        ]);
                        chat.model.set('demo/Robin');
                        page.set('offer');
                    }}
                />
                <Button
                    label="Search by source"
                    onPress={() => {
                        searchFor('npm:@sedge-qa/notes');
                        page.set('extensions');
                    }}
                />
            </If>
            <If when={page() === 'server'}>
                <If
                    when={!!server()}
                    else={
                        <AddServerSheet
                            onClose={() => page.set('tabs')}
                            busy={() => false}
                            onAdd={() => server.set('command')}
                            onPackage={(id, spec) =>
                                server.set([id, spec.package, ...(spec.args ?? [])].join(' · '))
                            }
                        />
                    }
                >
                    <Text>{server()}</Text>
                    <If
                        when={removed()}
                        else={
                            <McpCard
                                s={() => ({
                                    name: 'notes',
                                    target: '/opt/Sedge/sedge x --bun @tools/server-notes /My Notes',
                                    tools: 1,
                                    toolNames: ['list_notes'],
                                    exposure: 'direct',
                                    scope: 'global',
                                    state: 'connected',
                                    error: null,
                                })}
                                busy={() => false}
                                onChanged={() => {}}
                                onRemove={() => removed.set(true)}
                            />
                        }
                    >
                        <Text>Disconnected</Text>
                    </If>
                </If>
            </If>
            <If when={page() === 'approvals'}>
                <ApprovalChoice scope="chat" value={chat} change={(value) => chat.set(value)} />
                <ApprovalChoice
                    scope="mode"
                    value={unattended}
                    change={(value) => unattended.set(value)}
                />
                <Text>{`Chat ${chat()} · background ${unattended()}`}</Text>
            </If>
            <If when={page() === 'welcome'}>
                <Onboarding
                    startChat={(message) => {
                        draft.set(message);
                        page.set('draft');
                    }}
                />
            </If>
            <If when={page() === 'chat'}>
                <Chat />
            </If>
            <If when={page() === 'draft'}>
                <Text>{draft() || 'Empty message'}</Text>
            </If>
            <If when={page() === 'offer'}>
                <SetupOffer
                    entry={{
                        name: 'pi-chrome',
                        version: '1',
                        description: 'Connect your browser.',
                        source: 'npm:pi-chrome',
                        kind: 'package',
                    }}
                    choose={(choice) => page.set(choice === 'skip' ? 'tabs' : 'setup')}
                />
            </If>
            <If when={page() === 'books'}>
                <ExtensionSetup
                    entry={{
                        name: 'reader',
                        version: '2',
                        description: 'Your library loans.',
                        source: 'npm:reader',
                        kind: 'package',
                    }}
                    close={() => page.set('tabs')}
                />
            </If>
            <If when={page() === 'setup'}>
                <ExtensionSetup
                    entry={{
                        name: 'pi-chrome',
                        version: '1',
                        description: 'Connect your browser.',
                        source: 'npm:pi-chrome',
                        kind: 'package',
                    }}
                    close={() => page.set('tabs')}
                />
            </If>
            <If when={page() === 'directory'}>
                <Connectors />
                <If when={!!connectForm()}>
                    <ConnectForm />
                </If>
            </If>
            <If when={page() === 'extensions'}>
                <Extensions />
            </If>
        </View>
    );
}
mount(() => (
    <Window id="main" title="Sedge">
        <Journey />
        <ModelPicker />
    </Window>
));
