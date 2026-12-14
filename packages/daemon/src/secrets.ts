import { withFileUpdate, type SedgePaths } from '@sedge-hq/core';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, readFile, rename, rm, writeFile } from 'node:fs/promises';

/**
 * Where tokens and passwords live: the OS keychain (macOS Keychain, libsecret on Linux, Windows
 * Credential Manager) through Bun.secrets. The config only lists which settings are secret; the
 * values never sit in a file sedge or the agent reads. Each sedge home gets its own keychain
 * service, so a dev home and a real install never see each other's secrets.
 *
 * Where there is no keychain (a headless Linux box without a secret service), an owner-only file
 * in the sedge home stands in.
 */
export interface SecretStore {
    readonly get: (name: string) => Promise<string | undefined>;
    readonly set: (name: string, value: string) => Promise<void>;
    readonly delete: (name: string) => Promise<void>;
    /** `keychain` or `file`, for status lines. */
    readonly backend: 'keychain' | 'file';
}

const fileStore = (path: string): SecretStore => {
    const read = async () => {
        const raw = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return '{}';
            throw error;
        });
        // JSON parse errors can quote the content of a malformed credentials file.
        let data: unknown;
        try {
            data = JSON.parse(raw);
        } catch {
            data = null;
        }
        if (
            !data ||
            typeof data !== 'object' ||
            Array.isArray(data) ||
            !Object.values(data).every((value) => typeof value === 'string')
        ) {
            throw new Error(
                'The saved credentials file has an unexpected format. It has been left unchanged.',
            );
        }
        return data as Record<string, string>;
    };
    // Accounts and MCP use separate store handles. Serialize the entire
    // read, change and replace cycle for this path across all of them.
    const update = (change: (values: Record<string, string>) => void) =>
        withFileUpdate(path, async () => {
            const values = await read();
            change(values);
            const temp = `${path}.${randomUUID()}.tmp`;
            try {
                await writeFile(temp, JSON.stringify(values), { mode: 0o600, flag: 'wx' });
                await chmod(temp, 0o600);
                await rename(temp, path);
            } catch (error) {
                await rm(temp, { force: true }).catch(() => undefined);
                throw error;
            }
        });
    return {
        backend: 'file',
        get: async (name) => (await read())[name],
        set: (name, value) =>
            update((values) => {
                values[name] = value;
            }),
        delete: (name) =>
            update((values) => {
                delete values[name];
            }),
    };
};

/** Why a connection has no value for secrets it was connected with, and what to do about it. */
export const missingSecrets = (fields: ReadonlyArray<string>, backend: SecretStore['backend']) => {
    const what = `its ${fields.join(' and ')} ${fields.length === 1 ? "isn't" : "aren't"}`;
    return backend === 'keychain'
        ? `${what} in the keychain. Disconnect it and connect it again`
        : `${what} there. sedge may not have reached the keychain when it started: restart sedge, and if that doesn't help, disconnect it and connect it again`;
};

/** The keychain, as Bun.secrets has it. */
export type Keychain = Pick<typeof Bun.secrets, 'get' | 'set' | 'delete'>;

const TRIES = 4;

export const openSecretStore = async (
    paths: SedgePaths,
    secrets: Keychain = Bun.secrets,
    wait = 500,
): Promise<SecretStore> => {
    // SEDGE_SECRET_STORE=file skips the keychain: for machines without one, and sandboxes that
    // must not touch yours.
    if (process.env.SEDGE_SECRET_STORE === 'file') return fileStore(paths.secrets);
    const service = `sh.sedge.${createHash('sha256').update(paths.home).digest('hex').slice(0, 12)}`;
    const keychain: SecretStore = {
        backend: 'keychain',
        get: async (name) => (await secrets.get({ service, name })) ?? undefined,
        set: (name, value) => secrets.set({ service, name, value }),
        delete: async (name) => {
            await secrets.delete({ service, name });
        },
    };
    // A round trip proves a keychain is there and unlocked. Under a name of this process' own: two
    // that start together would delete each other's. And more than once: a keychain that's busy for a
    // moment, taken for none, would leave every connection without its secrets until the next start.
    const probe = `sedge.probe.${process.pid}.${randomUUID()}`;
    // A machine that keeps them in the file has no keychain, and needn't wait for one.
    const tries = existsSync(paths.secrets) ? 1 : TRIES;
    let problem: unknown = 'it did not give back what was put in';
    for (let attempt = 1; attempt <= tries; attempt++) {
        try {
            await keychain.set(probe, 'ok');
            const ok = (await keychain.get(probe)) === 'ok';
            await keychain.delete(probe);
            if (ok) return keychain;
        } catch (error) {
            problem = error;
        }
        if (attempt < tries) await Bun.sleep(wait);
    }
    console.warn(
        `[secrets] No keychain (${problem instanceof Error ? problem.message : String(problem)}): using ${paths.secrets}`,
    );
    return fileStore(paths.secrets);
};
