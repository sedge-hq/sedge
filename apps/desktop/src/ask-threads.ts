// The conversations that worked on a place (an app, a dashboard, the workflows), for its Ask sedge
// panel: the ones asked from that panel, and chats that saved that app or dashboard. Newest first:
// the panel opens on the latest, and its picker lists the rest.
import fs from 'fs/promises';
import { placeKey, savedIn } from './ask-places';
import { chats, type Chat } from './chats';

const SAVES: Record<string, string> = {
    app: 'save_app',
    dashboard: 'save_dashboard',
    workflows: 'save_workflow',
};

export async function threadsFor(key: string): Promise<Chat[]> {
    const [kind = '', name = ''] = key.split(':');
    const tool = SAVES[kind];
    const found: Chat[] = [];
    for (const chat of chats()) {
        if (chat.place && placeKey(chat.place) === key) {
            found.push(chat);
            continue;
        }
        if (!tool || !name || chat.place) continue;
        const text = await fs.readFile(chat.path, 'utf8').catch(() => '');
        if (savedIn(text as string, tool, name)) found.push(chat);
    }
    return found.toSorted((a, b) => b.at - a.at);
}
