import { defineSignal, field } from '@sedge-hq/kit';
import { watchRoom } from './chat';
import { validateMattermost, mattermost, mattermostSettings } from './mattermost';

export default defineSignal({
    validate: validateMattermost,
    name: 'mattermost-channel',
    summary: 'new posts in one Mattermost channel',
    settings: {
        ...mattermostSettings,
        channel: field.text('The channel ID in Channel Info. Add the bot to this channel first.'),
    },
    async *watch(settings, kit) {
        yield* watchRoom(await mattermost(settings, kit), kit);
    },
});
