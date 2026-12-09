import {
    type AuthenticationCreds,
    type AuthenticationState,
    BufferJSON,
    initAuthCreds,
    proto,
    type SignalDataTypeMap,
} from '@whiskeysockets/baileys';

/** The channel's `memo`, as the kit gives it. */
export interface Memo {
    readonly get: (key: string) => Promise<string | undefined>;
    readonly set: (key: string, value: string) => Promise<void>;
}

/**
 * The link to your WhatsApp (keys and sessions), kept in the channel's memo rather than files.
 * Unlinking starts a new generation, so an old link's keys are never read again.
 */
export const memoAuthState = async (memo: Memo) => {
    const generation = (await memo.get('auth-generation')) ?? '0';
    const key = (name: string) => `auth:${generation}:${name}`;
    const read = async <A>(name: string): Promise<A | undefined> => {
        const saved = await memo.get(key(name));
        return saved ? (JSON.parse(saved, BufferJSON.reviver) as A) : undefined;
    };
    const write = (name: string, value: unknown) =>
        memo.set(key(name), JSON.stringify(value, BufferJSON.replacer));

    const creds = (await read<AuthenticationCreds>('creds')) ?? initAuthCreds();
    const state: AuthenticationState = {
        creds,
        keys: {
            get: async (type, ids) => {
                const found: { [id: string]: SignalDataTypeMap[typeof type] } = {};
                for (const id of ids) {
                    let value = await read<SignalDataTypeMap[typeof type]>(`${type}-${id}`);
                    if (type === 'app-state-sync-key' && value)
                        value = proto.Message.AppStateSyncKeyData.fromObject(
                            value as object,
                        ) as unknown as SignalDataTypeMap[typeof type];
                    if (value !== undefined) found[id] = value;
                }
                return found;
            },
            set: async (data) => {
                for (const [type, values] of Object.entries(data)) {
                    for (const [id, value] of Object.entries(values ?? {})) {
                        // The memo has no delete: an empty value is a removed one.
                        if (value) await write(`${type}-${id}`, value);
                        else await memo.set(key(`${type}-${id}`), '');
                    }
                }
            },
        },
    };
    return {
        state,
        saveCreds: () => write('creds', state.creds),
        /** Forgets the link: the next start pairs again. */
        unlink: () => memo.set('auth-generation', String(Number(generation) + 1)),
    };
};
