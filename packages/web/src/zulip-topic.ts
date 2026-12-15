import { defineSignal, field } from '@sedge-hq/kit';
import { watchRoom } from './chat';
import { validateZulip, zulip, zulipSettings } from './zulip';

export default defineSignal({
    validate: validateZulip,
    name: 'zulip-topic',
    summary: 'new posts in a Zulip channel or a single topic',
    settings: {
        ...zulipSettings,
        channel: field.text('The name of a channel the bot can read.'),
        topic: field.optional(field.text('Watch just this topic.')),
    },
    async *watch(settings, kit) {
        yield* watchRoom(await zulip(settings, kit), kit);
    },
});
