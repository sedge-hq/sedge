import { defineSignal, field } from '@sedge-hq/kit';
import { watchRoom } from './chat';
import { rocketChat, rocketSettings, validateRocket } from './rocketchat';

export default defineSignal({
    name: 'rocketchat-channel',
    summary: 'new messages in a public Rocket.Chat channel',
    settings: {
        ...rocketSettings,
        channel: field.text(
            'A public channel name, like #announcements. Add your bot to the channel first.',
        ),
    },
    validate: validateRocket,
    async *watch(s, kit) {
        yield* watchRoom(await rocketChat(s, kit), kit);
    },
});
