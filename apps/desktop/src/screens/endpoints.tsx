// Endpoints: servers of your own that speak OpenAI's API (a company's gateway, Azure, Ollama, LM Studio,
// vLLM), on Models and in the welcome. The daemon asks one for its models and keeps its key with your
// other model keys (AddEndpoint, RemoveEndpoint), as the terminal's /endpoints does.
import { signal, Text, View } from 'nsh';
import { AlertDialog, Input } from 'nsh/base';
import { messageOf } from '../daemon';
import { words } from '../prefs';
import { Popup } from '../popup';
import { daemon, type Endpoint, endpoints, models, refreshSettings } from '../store';
import { chatsSignedIn } from '../tabs';
import { C, R, S, T, z, DANGER } from '../theme';
import { Button, Muted, RowAction } from '../ui';

type Form = { name: string; url: string; key: string; models: string };

/** The open form. */
export const endpointForm = signal<Form | null>(null);
const saving = signal(false);
const error = signal('');
let afterwards: (() => void) | undefined;

export const loadEndpoints = () =>
    daemon.call<Endpoint[]>('Endpoints').then(
        (list) => endpoints.set(list),
        () => undefined,
    );
daemon.onConnect(() => void loadEndpoints());

/** Servers running on this computer that aren't added yet. */
type Server = { name: string; url: string; models: number; locked: boolean };
const servers = signal<Server[]>([]);
export const lookForServers = () =>
    daemon.call<Server[]>('FindServers').then(
        (list) => servers.set(list),
        () => undefined,
    );

/** Ways to start: what each is usually called, where it usually is, and what it needs. */
const PRESETS: Array<Pick<Form, 'name' | 'url'> & { hint: string; example?: string }> = [
    {
        name: 'Azure OpenAI',
        url: '',
        example: 'https://your-resource.openai.azure.com',
        hint: 'Paste the address of your resource, or of a deployment. Leave the key empty to use your Microsoft account: install the Azure CLI and run az login first. With a key, name your deployments under Models.',
    },
    {
        name: 'Microsoft Foundry',
        url: '',
        example: 'https://your-resource.services.ai.azure.com',
        hint: 'Paste the address of your resource or project. Leave the key empty to use your Microsoft account: install the Azure CLI and run az login first. With a key, name your deployments under Models.',
    },
    {
        name: 'Ollama',
        url: 'http://localhost:11434/v1',
        hint: 'Ollama has to be running, and needs no key. Set its context length to 32K or more in its settings: agents need it.',
    },
    {
        name: 'LM Studio',
        url: 'http://localhost:1234/v1',
        hint: 'Its server has to be on (Developer), and needs no key. Load the model with 32K of context or more.',
    },
    {
        name: 'llama.cpp',
        url: 'http://localhost:9931/v1',
        hint: 'llama serve has to be running. Older versions listen on 8080.',
    },
    {
        name: 'Unsloth',
        url: 'http://localhost:8888/v1',
        hint: 'Its key starts with sk-unsloth- and is in its Settings, under API.',
    },
    {
        name: 'vLLM',
        url: 'http://localhost:8000/v1',
        hint: 'It needs a key only if you started it with one.',
    },
];

/** The kind of server a search names: "ollama" is Ollama, "azure" Azure OpenAI. */
export const endpointNamed = (query: string) => {
    const q = query
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
    return q
        ? PRESETS.find((each) =>
              each.name
                  .toLowerCase()
                  .replace(/[^a-z0-9]/g, '')
                  .startsWith(q),
          )?.name
        : undefined;
};

export function openEndpoint(preset?: string, done?: () => void) {
    const start = PRESETS.find((each) => each.name === preset);
    error.set('');
    afterwards = done;
    void lookForServers();
    endpointForm.set({ name: start?.name ?? '', url: start?.url ?? '', key: '', models: '' });
}

/** One that's running here: added at once, or the form for its key. */
function take(server: Server, done?: () => void) {
    error.set('');
    if (done) afterwards = done;
    endpointForm.set({ name: server.name, url: server.url, key: '', models: '' });
    if (!server.locked) void add();
}

/** "Ollama · 3 models", and that it's running. */
const serverLine = (s: Server) =>
    s.locked
        ? `Running on ${words.computer}. It wants a key.`
        : `Running on ${words.computer} · ${s.models === 1 ? '1 model' : `${s.models} models`}`;

function ServerRow(props: { s: () => Server; first: () => boolean; onAdd: () => void }) {
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                paddingHorizontal: S.lg,
                paddingVertical: S.sm + 2,
                borderTopWidth: props.first() ? 0 : 1,
                borderColor: C().border,
            }}
        >
            <View style={{ flex: 1, gap: z(2) }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {props.s().name}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{serverLine(props.s())}</Text>
            </View>
            <Button
                label={props.s().locked ? 'Add…' : 'Add'}
                disabled={saving()}
                onPress={props.onAdd}
            />
        </View>
    );
}

const card = () =>
    ({
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.md,
        backgroundColor: C().raised,
    }) as const;

const set = (change: Partial<Form>) => endpointForm.set({ ...endpointForm()!, ...change });

async function add() {
    const form = endpointForm();
    if (!form || saving()) return;
    saving.set(true);
    error.set('');
    try {
        const names = form.models.split(',').flatMap((each) => each.trim() || []);
        await daemon.call('AddEndpoint', {
            name: form.name,
            url: form.url,
            ...(form.key.trim() ? { key: form.key } : {}),
            ...(names.length ? { models: names } : {}),
        });
        endpointForm.set(null);
        await Promise.all([loadEndpoints(), lookForServers(), refreshSettings()]);
        void chatsSignedIn();
        if (!models()?.daemon) afterwards?.();
    } catch (e) {
        error.set(messageOf(e));
    } finally {
        saving.set(false);
    }
}

async function remove(endpoint: Endpoint) {
    const { action } = await AlertDialog.show({
        title: `Remove ${endpoint.name}?`,
        description:
            'Its key is deleted too. Agents that use one of its models go back to the default.',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'remove', label: 'Remove', role: 'destructive' },
        ],
    });
    if (action !== 'remove') return;
    await daemon.call('RemoveEndpoint', { id: endpoint.id }).catch(() => undefined);
    await Promise.all([loadEndpoints(), refreshSettings()]);
    void chatsSignedIn();
}

function Field(props: {
    label: string;
    help?: string;
    placeholder: string;
    masked?: boolean;
    get: () => string;
    set: (value: string) => void;
}) {
    return (
        <View style={{ gap: z(4) }}>
            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>{props.label}</Text>
            <If when={props.help}>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.help!}</Text>
            </If>
            <Input
                value={props.get()}
                masked={props.masked}
                onChange={({ value }) => props.set(value)}
                onSubmit={() => void add()}
                submitBehavior="submit"
                accessibilityLabel={props.label}
                placeholder={props.placeholder}
                style={{
                    fontSize: T.ui,
                    height: z(32),
                    paddingHorizontal: S.sm + 2,
                    borderRadius: R.sm,
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().sunken,
                    color: C().fg,
                    placeholderColor: C().fg3,
                }}
            />
        </View>
    );
}

export function EndpointSheet() {
    const form = () => endpointForm() ?? { name: '', url: '', key: '', models: '' };
    const preset = () => PRESETS.find((each) => each.name === form().name);
    const hint = () => preset()?.hint;
    return (
        <Popup
            label="Add an endpoint"
            onClose={() => endpointForm.set(null)}
            width={520}
            top={80}
            backdropCloses={false}
            style={{ padding: S.xl, gap: S.md }}
        >
            <View style={{ gap: z(4) }}>
                <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                    Add an endpoint
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                    A server of your own, or your company's, that speaks OpenAI's API.
                </Text>
            </View>
            <If when={servers().length > 0}>
                <View style={card()}>
                    <Each of={servers()} key={(x: Server) => x.url}>
                        {(x, i) => (
                            <ServerRow s={x} first={() => i() === 0} onAdd={() => take(x())} />
                        )}
                    </Each>
                </View>
            </If>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                <Each
                    of={PRESETS.filter((p) => !servers().some((x) => x.name === p.name))}
                    key={(p: (typeof PRESETS)[number]) => p.name}
                >
                    {(p) => (
                        <Button
                            label={p().name}
                            onPress={() => set({ name: p().name, url: p().url })}
                        />
                    )}
                </Each>
            </View>
            <If when={hint()}>
                <Muted>{hint()!}</Muted>
            </If>
            <Field
                label="Name"
                placeholder="Work"
                get={() => form().name}
                set={(name) => set({ name })}
            />
            <Field
                label="Address"
                placeholder={preset()?.example ?? 'https://api.example.com/v1'}
                get={() => form().url}
                set={(url) => set({ url })}
            />
            <Field
                label="API key"
                placeholder={
                    preset()?.example
                        ? 'Empty for your Microsoft account'
                        : 'Empty if it needs none'
                }
                masked
                get={() => form().key}
                set={(key) => set({ key })}
            />
            <Field
                label="Models"
                help="Only if you want some of them, or the server doesn't list them."
                placeholder="Names, with commas between"
                get={() => form().models}
                set={(names) => set({ models: names })}
            />
            <If when={error()}>
                <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                    {error()}
                </Text>
            </If>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                <Button label="Cancel" onPress={() => endpointForm.set(null)} />
                <Button
                    label={saving() ? 'Asking it for its models…' : 'Add'}
                    tone="primary"
                    disabled={saving() || !form().name.trim() || !form().url.trim()}
                    onPress={() => void add()}
                />
            </View>
        </Popup>
    );
}

/** The section on the Models page. */
export function Endpoints(props: { onAdded: () => void }) {
    void loadEndpoints();
    void lookForServers();
    return (
        <View style={{ gap: S.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <View style={{ flex: 1, gap: z(2) }}>
                    <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        Endpoints
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        {`Servers that speak OpenAI's API: your company's, Azure OpenAI and Microsoft Foundry, or Ollama, LM Studio and llama.cpp on ${words.computer}.`}
                    </Text>
                </View>
                <Button
                    label="Add an endpoint…"
                    onPress={() => openEndpoint(undefined, props.onAdded)}
                />
            </View>
            <If when={endpoints().length + servers().length > 0}>
                <View style={card()}>
                    <Each of={endpoints()} key={(e: Endpoint) => e.id}>
                        {(e, i) => (
                            <View
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: S.md,
                                    paddingHorizontal: S.lg,
                                    paddingVertical: S.md,
                                    borderTopWidth: i() === 0 ? 0 : 1,
                                    borderColor: C().border,
                                }}
                            >
                                <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                                    <Text
                                        style={{
                                            fontSize: T.ui,
                                            fontWeight: '600',
                                            color: C().fg,
                                            numberOfLines: 1,
                                            textOverflow: 'ellipsis',
                                        }}
                                    >
                                        {e().name}
                                    </Text>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            color: C().fg3,
                                            numberOfLines: 1,
                                            textOverflow: 'ellipsis',
                                        }}
                                    >
                                        {`${e().microsoft ? 'Your Microsoft account · ' : ''}${e().url} · ${e().models.length === 1 ? e().models[0]! : `${e().models.length} models`}`}
                                    </Text>
                                </View>
                                <RowAction label="Remove…" onPress={() => void remove(e())} />
                            </View>
                        )}
                    </Each>
                    <Each of={servers()} key={(x: Server) => x.url}>
                        {(x, i) => (
                            <ServerRow
                                s={x}
                                first={() => i() === 0 && endpoints().length === 0}
                                onAdd={() => take(x(), props.onAdded)}
                            />
                        )}
                    </Each>
                </View>
            </If>
        </View>
    );
}
