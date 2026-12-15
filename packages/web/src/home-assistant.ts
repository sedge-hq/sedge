import { defineSignal, field, secret, type Settings } from '@sedge-hq/kit';
import { chatServer } from './chat';

const settings = {
    server: field.text(
        'Your Home Assistant HTTPS address, or http://localhost:8123 if it runs on this computer.',
    ),
    entity: field.text(
        'One entity ID. Find it under Settings → Devices & services → Entities, for example binary_sensor.front_door.',
    ),
    state: field.optional(
        field.text(
            'Alert only when it changes to this state, like on or off. Leave empty for every change.',
        ),
    ),
    token: secret(
        'A long-lived access token from your Home Assistant profile. It grants the account’s full access. Use a dedicated user with limited access.',
    ),
    seconds: field.optional(
        field.number(
            'Seconds between checks, at least 5. Defaults to 30. Shorter changes can be missed.',
        ),
    ),
};

function target(s: Omit<Settings<typeof settings>, 'token'>) {
    const base = chatServer(s.server);
    const entity = s.entity.trim();
    if (!/^[a-z][a-z\d_]*\.[a-z\d_]+$/.test(entity))
        throw new Error('Use the entity ID, for example binary_sensor.front_door.');
    const seconds = s.seconds ?? 30;
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > 86400)
        throw new Error('Choose a whole number of seconds from 5 to 86400.');
    return { url: base.href.replace(/\/$/, '') + '/api/states/' + entity, entity, seconds };
}

export default defineSignal({
    name: 'home-assistant',
    summary: 'changes in one device or sensor state on your Home Assistant server',
    settings,
    validate: target,
    async *watch(s, kit) {
        const { url, entity, seconds } = target(s);
        const match = s.state?.trim().toLowerCase();
        let previous = await kit.memo.get('state');
        while (!kit.signal.aborted) {
            const response = await fetch(url, {
                signal: AbortSignal.any([kit.signal, AbortSignal.timeout(15_000)]),
                redirect: 'error',
                headers: { authorization: 'Bearer ' + s.token, accept: 'application/json' },
            });
            if (!response.ok) {
                await response.body?.cancel();
                const hint =
                    response.status === 401
                        ? 'Check the access token.'
                        : response.status === 404
                          ? 'Check the entity ID.'
                          : 'Check your server address and access.';
                throw new Error('Home Assistant returned ' + response.status + '. ' + hint);
            }
            // Attributes can include exact location or media URLs. Only the chosen state belongs here.
            const reading = (await response.json()) as {
                entity_id?: string;
                state?: string;
                last_changed?: string;
            };
            if (reading?.entity_id !== entity || typeof reading.state !== 'string')
                throw new Error('Home Assistant didn’t return this entity’s state.');
            const state = reading.state;
            if (previous !== state) {
                if (previous !== undefined && (!match || state.toLowerCase() === match)) {
                    yield {
                        text: entity + ' changed from ' + previous + ' to ' + state + '.',
                        ...(reading.last_changed
                            ? { key: entity + ':' + reading.last_changed }
                            : {}),
                        details: { entity, previous, state, at: reading.last_changed },
                    };
                }
                if (kit.signal.aborted) return;
                await kit.memo.set('state', state);
                previous = state;
            }
            kit.status('Watching ' + entity);
            await kit.sleep(seconds * 1000);
        }
    },
});
