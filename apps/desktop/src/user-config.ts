// Read the same saved settings in onboarding, the agent editor and Settings.
import { signal } from 'nsh';
import { backgroundOptions } from './agent-words';
import { showToast } from './chatmeta';
import { messageOf } from './daemon';
import { chatOptions } from './pickers';
import { sessions } from './sessions';
import { daemon } from './store';

export const config = signal<Record<string, any>>({});
const loaded = signal(false);
export const configUnavailable = signal(false);
let revision = 0;

export const loadConfig = async () => {
    const request = ++revision;
    configUnavailable.set(false);
    try {
        const response = await daemon.call<{ config: Record<string, any> }>('ReadConfig');
        if (request !== revision) return;
        config.set(response.config);
        loaded.set(true);
        // A session with its own choice keeps it. Other chips reflect the new default now.
        for (const chat of sessions())
            chat.setChatDefault(response.config.permissions?.chat ?? 'allow');
    } catch {
        if (request !== revision) return;
        loaded.set(false);
        configUnavailable.set(true);
        // A disconnected daemon will also retry on connect.
    }
};

export const approvals = {
    chat: { title: 'New chats', options: chatOptions, initial: 'allow' },
    mode: { title: 'Background work', options: backgroundOptions, initial: 'ask' },
};
export type Scope = keyof typeof approvals;
export const approvalDefault = (scope: Scope): string | undefined =>
    loaded() ? (config().permissions?.[scope] ?? approvals[scope].initial) : undefined;

const pending = signal<Partial<Record<Scope, { value: string }>>>({});
export const selectedApproval = (scope: Scope) => pending()[scope]?.value ?? approvalDefault(scope);
export const savingApproval = () => !!Object.keys(pending()).length;

// Both rows change the same config file. Preserve click order, even on a slow connection.
let saving = Promise.resolve();
export function setApprovalDefault(scope: Scope, value: string) {
    if (!loaded() || value === selectedApproval(scope)) return;
    // A quick Ask → Auto → Ask must not mark the last write as finished after the first.
    const request = { value };
    pending.set({ ...pending(), [scope]: request });
    saving = saving.then(async () => {
        try {
            await daemon.call('UpdateConfig', { changes: { permissions: { [scope]: value } } });
            await loadConfig();
        } catch (e) {
            showToast(`Couldn’t change approvals. ${messageOf(e)}`);
        } finally {
            if (pending()[scope] === request) {
                const remaining = { ...pending() };
                delete remaining[scope];
                pending.set(remaining);
            }
        }
    });
}
