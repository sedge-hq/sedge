import { defineSignal } from '@sedge-hq/kit';
import { watchRoom } from './chat';
import { validateMatrix, matrix, matrixSettings } from './matrix';

export default defineSignal({
    validate: validateMatrix,
    name: 'matrix-room',
    summary: 'new messages in one unencrypted Matrix room',
    settings: matrixSettings,
    async *watch(settings, kit) {
        yield* watchRoom(await matrix(settings, kit, false), kit);
    },
});
