// Apps and dashboards in the sidebar with the mouse (sidebar-test-app.tsx): a right-click opens
// what their own pages' More menus have, and Rename edits the title in place.
import { describe, expect, open, test } from 'nsh/test';

const desktop = { platform: 'macos', width: 320, height: 800 } as const;
const labels = (menu: Array<{ label: string }> | null) => (menu ?? []).map((e) => e.label);

describe('apps in the sidebar', () => {
    test("a dashboard's right-click has what its page's More has", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:Home');
        expect(labels(app.menu())).toEqual([
            'Open',
            'Rename',
            'Background…',
            'Ask sedge…',
            'Reload',
            'Remove dashboard',
        ]);
    });

    test("an app's right-click puts it on a dashboard, asks sedge, reloads or removes it", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:To do');
        expect(labels(app.menu())).toEqual([
            'Open',
            'Rename',
            'Put on a dashboard…',
            'Ask sedge…',
            'Reload',
            'Remove app…',
        ]);
    });

    test('Rename edits the title right there in the sidebar', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:Home');
        await app.chooseMenuItem('Rename');
        await app.type('text:Home', 'Ops\n');
        await app.waitFor('text:Ops');
    });
});

describe('agents in the sidebar', () => {
    test("sedge's own menu opens its conversation, settings, activity and memory, and can't remove it", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:sedge');
        expect(labels(app.menu())).toEqual([
            'Open conversation',
            'Settings…',
            'Activity',
            'Memory',
        ]);
    });

    test('another agent can be removed from its menu, after you say so', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:ci');
        expect(labels(app.menu())).toEqual([
            'Open conversation',
            'Settings…',
            'Activity',
            'Memory',
            'Remove agent…',
        ]);
        // It asks first, saying what goes and what stays; Cancel leaves the agent where it was.
        const asked: Array<{ title?: string | null; message?: string | null }> = [];
        app.onDialog((dialog) => (asked.push(dialog), 'Cancel'));
        await app.chooseMenuItem('Remove agent…');
        expect(asked[0]?.title).toBe('Remove the agent "ci"?');
        expect(asked[0]?.message).toContain('memory folder stay');
        await app.waitFor('text:ci');
    });
});
