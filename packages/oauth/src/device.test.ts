import { afterEach, describe, expect, it, vi } from 'vitest';
import { startGitHubDeviceSignIn } from './index';

const challenge = {
    device_code: 'private-device-credential',
    user_code: 'ABCD-1234',
    verification_uri: 'https://github.com/login/device',
    interval: 2,
    expires_in: 90,
};

function device(...answers: Record<string, unknown>[]) {
    vi.useFakeTimers();
    const sent: { url: string; body: Record<string, string>; at: number }[] = [];
    const start = Date.now();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        sent.push({
            url,
            body: Object.fromEntries(
                init.body instanceof URLSearchParams
                    ? init.body
                    : new URLSearchParams(typeof init.body === 'string' ? init.body : ''),
            ),
            at: Date.now() - start,
        });
        return Response.json(answers.shift() ?? { error: 'unexpected_request' });
    });
    return sent;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('GitHub sign-in with a public client ID', () => {
    it('shows only the user code and waits longer when GitHub asks, then identifies the account', async () => {
        const sent = device(
            { ...challenge, verification_uri: 'https://invalid.example/' },
            { error: 'authorization_pending' },
            { error: 'slow_down' },
            { access_token: 'private-token', scope: 'repo, read:user' },
            { login: 'lin' },
        );
        const flow = await startGitHubDeviceSignIn('shared-app', ['repo', 'read:user']);
        expect(flow.url).toBe('https://github.com/login/device');
        expect(flow.userCode).toBe(challenge.user_code);
        expect(JSON.stringify(flow)).not.toContain(challenge.device_code);
        expect(sent[0]).toMatchObject({
            url: 'https://github.com/login/device/code',
            body: { client_id: 'shared-app', scope: 'repo read:user' },
        });
        await vi.advanceTimersByTimeAsync(10999);
        expect(sent.map((r) => r.at)).toEqual([0, 2000, 4000]);
        await vi.advanceTimersByTimeAsync(1);
        expect(await flow.done).toEqual({
            accessToken: 'private-token',
            address: 'lin',
            scopes: ['repo', 'read:user'],
        });
        expect(sent[3]).toEqual({
            url: 'https://github.com/login/oauth/access_token',
            body: {
                client_id: 'shared-app',
                device_code: challenge.device_code,
                grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            },
            at: 11000,
        });
        expect(sent[4]?.url).toBe('https://api.github.com/user');
    });
    it('stops immediately on Cancel, before sending a device credential', async () => {
        const sent = device(challenge);
        const flow = await startGitHubDeviceSignIn('shared-app', ['repo']);
        flow.cancel();
        await expect(flow.done).rejects.toThrow(/cancelled/);
        await vi.advanceTimersByTimeAsync(95000);
        expect(sent).toHaveLength(1);
    });
    it('stops on expiry even if GitHub has not yet allowed a first poll', async () => {
        const sent = device({ ...challenge, expires_in: 1 });
        const flow = await startGitHubDeviceSignIn('shared-app', ['repo']);
        const done = expect(flow.done).rejects.toThrow(/expired/);
        await vi.advanceTimersByTimeAsync(3000);
        await done;
        expect(sent).toHaveLength(1);
    });
    it('explains which setting is missing without showing the provider response', async () => {
        device({ error: 'device_flow_disabled', error_description: 'private response' });
        await expect(startGitHubDeviceSignIn('shared-app', [])).rejects.toThrow(
            /^Enable Device Flow.*settings.*secret\.$/,
        );
    });
    it('stops polling after a refusal', async () => {
        const sent = device(challenge, { error: 'access_denied' });
        const flow = await startGitHubDeviceSignIn('shared-app', ['repo']);
        const done = expect(flow.done).rejects.toThrow(/declined/);
        await vi.advanceTimersByTimeAsync(95000);
        await done;
        expect(sent).toHaveLength(2);
    });
});
