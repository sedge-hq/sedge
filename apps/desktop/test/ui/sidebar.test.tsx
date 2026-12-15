// Apps and dashboards in the sidebar with the mouse (sidebar-test-app.tsx): a right-click opens
// what their own pages' More menus have, and Rename edits the title in place.
import { describe, expect, open, test } from 'nsh/test';

const desktop = { platform: 'macos', width: 320, height: 800 } as const;
/** A menu's own items, with its submenus' items ("Icon > 🎹") counted as the one item they're under. */
const labels = (menu: Array<{ label: string }> | null) => [
    ...new Set((menu ?? []).map((e) => e.label.split(' > ')[0]!)),
];

describe('apps in the sidebar', () => {
    test("a dashboard's right-click has what its page's More has", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:Team board');
        // Pin or Unpin, as the dev home's pins have it.
        expect(labels(app.menu()).map((l) => (l === 'Unpin' ? 'Pin' : l))).toEqual([
            'Open',
            'Background',
            'Ask sedge',
            'Reload',
            'Rename',
            'Icon and colour',
            'Pin',
            'Archive',
            'Delete',
        ]);
    });

    test("an app's right-click puts it on a dashboard, asks sedge, reloads or removes it", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:To do');
        // Pin or Unpin, as the dev home's pins have it.
        expect(labels(app.menu()).map((l) => (l === 'Unpin' ? 'Pin' : l))).toEqual([
            'Open',
            'Put on a dashboard',
            'Ask sedge',
            'Reload',
            'Rename',
            'Icon and colour',
            'Pin',
            'Archive',
            'Delete',
        ]);
    });

    test('Rename edits the title right there in the sidebar', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:Team board');
        await app.chooseMenuItem('Rename');
        await app.type('text:Team board', 'Ops\n');
        await app.waitFor('text:Ops');
    });
});

describe('pinning in the sidebar', () => {
    test('an app found by the filter can be pinned, and Unpin takes it out of Pinned', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        // The pins are the dev home's preferences: start with Reading list not pinned.
        if (app.count('text:Reading list')) {
            await app.rightClick('text:Reading list');
            await app.chooseMenuItem('Unpin');
        }
        await app.waitUntil(() => app.count('text:Reading list') === 0);
        // Filtering shows what matches, pinned or not.
        await app.type('label:Filter chats, projects and agents', 'Reading');
        await app.waitFor('text:Reading list');
        await app.rightClick('text:Reading list');
        await app.chooseMenuItem('Pin');
        await app.press('label:Clear the filter');
        await app.waitUntil(() => app.count('text:Reading list') === 1);
        await app.rightClick('text:Reading list');
        await app.chooseMenuItem('Unpin');
        await app.waitUntil(() => app.count('text:Reading list') === 0);
    });
});

describe('the places and the pages at the foot', () => {
    test("every page that isn't a place is a click away at the foot of the sidebar", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        for (const place of ['Home', 'Apps', 'Flows', 'Agents', 'Inbox'])
            expect(app.count(`text:${place}`)).toBeGreaterThan(0);
        for (const page of [
            'Channels',
            'Signals',
            'Browser',
            'Memory',
            'Models',
            'Connectors',
            'Manual',
        ])
            expect(app.count(`label:${page}`), page).toBe(1);
    });
});

describe('archiving in the sidebar', () => {
    test('an archived app leaves the sidebar, and Archived brings it back', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        const archived = async () => {
            await app.press('label:Which chats to show');
            await app.chooseMenuItem('Archived');
        };
        // The archive is the dev home's preferences: start with To do in the sidebar.
        if (app.count('text:To do') === 0) {
            await archived();
            await app.press('label:Unarchive To do');
            await app.keyboard.press('escape');
        }
        await app.waitUntil(() => app.count('text:To do') === 1);
        await app.rightClick('text:To do');
        await app.chooseMenuItem('Archive');
        await app.waitUntil(() => app.count('text:To do') === 0);
        // Archived lists it, and Unarchive puts it back in the sidebar.
        await archived();
        await app.waitUntil(() => app.count('text:To do') === 1);
        await app.press('label:Unarchive To do');
        await app.keyboard.press('escape');
        await app.waitUntil(
            () => app.count('text:To do') === 1 && app.count('label:Unarchive To do') === 0,
        );
    });
});

describe('agents in the sidebar', () => {
    test("sedge's own menu opens its conversation, settings, activity and memory, and can't remove it", async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:sedge');
        // Pin or Unpin, as the dev home's pins have it.
        expect(labels(app.menu()).map((l) => (l === 'Unpin' ? 'Pin' : l))).toEqual([
            'Open conversation',
            'Settings',
            'Activity',
            'Memory',
            'Icon and colour',
            'Pin',
        ]);
    });

    test('another agent can be removed from its menu, after you say so', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.rightClick('text:ci');
        // Pin or Unpin, as the dev home's pins have it.
        expect(labels(app.menu()).map((l) => (l === 'Unpin' ? 'Pin' : l))).toEqual([
            'Open conversation',
            'Settings',
            'Activity',
            'Memory',
            'Icon and colour',
            'Pin',
            'Delete',
        ]);
        // It asks first, saying what goes and what stays; Cancel leaves the agent where it was.
        const asked: Array<{ title?: string | null; message?: string | null }> = [];
        app.onDialog((dialog) => (asked.push(dialog), 'Cancel'));
        await app.chooseMenuItem('Delete');
        expect(asked[0]?.title).toBe('Delete the agent "ci"?');
        expect(asked[0]?.message).toContain('memory folder stay');
        await app.waitFor('text:ci');
    });
});

describe('chats in the sidebar', () => {
    test('a day collapses and opens again from its header', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.waitFor('text:Plan the release');
        await app.press('text:Today');
        await app.waitUntil(() => app.count('text:Plan the release') === 0);
        expect(app.count('text:Fix the login page')).toBe(0);
        await app.press('text:Today');
        await app.waitFor('text:Fix the login page');
    });
});

describe('open tabs in the sidebar', () => {
    /** An app's right-click menu, once it's settled into `want` (after a pin moves its row). */
    const menuOfApp = async (
        app: Awaited<ReturnType<typeof open>>,
        want: (labels: string[]) => boolean,
        title = 'To do',
    ) => {
        for (let i = 0; i < 20; i++) {
            await app.rightClick('text:' + title);
            const shown = labels(app.menu());
            await app.keyboard.press('escape');
            if (want(shown)) return shown;
            await app.wait(100);
        }
        throw new Error(title + ' never got that menu');
    };

    test('an explicit pin keeps a dashboard tile visible, and folding Pinned or unpinning it leaves its tab in Open', async () => {
        const app = await open('../../sidebar-test-app.tsx', { ...desktop, height: 940 });
        const title = 'Inbox traffic';
        const row = 'text:' + title;
        await app.waitFor('text:Team board');
        await app.waitFor(row);
        await app.press(row);
        await app.press('text:Pinned');
        await menuOfApp(app, (items) => items.includes('Close') && items.includes('Unpin'), title);
        expect(app.count(row)).toBe(1);
        await app.press('text:Pinned');
        await menuOfApp(app, (items) => items.includes('Put on a dashboard'), title);
        expect(app.count(row)).toBe(1);
        await app.type('label:Filter chats, projects and agents', 'traffic');
        await app.waitFor('text:Matches');
        expect(app.count(row)).toBe(1);
        await app.press('label:Clear the filter');
        await app.rightClick(row);
        await app.chooseMenuItem('Unpin');
        await menuOfApp(app, (items) => items.includes('Close') && items.includes('Pin'), title);
        expect(app.count(row)).toBe(1);
        await app.rightClick(row);
        await app.chooseMenuItem('Close');
        await app.waitUntil(() => app.count(row) === 0);
    });

    test('what an open tab shows is listed once: in Pinned while pinned, in Open when not', async () => {
        const app = await open('../../sidebar-test-app.tsx', desktop);
        await app.waitFor('text:Open');
        // Opening the pinned app gives it a tab, which Pinned's row stands for.
        await app.press('text:To do');
        await app.waitUntil(() => app.count('text:To do') === 1);
        await app.rightClick('text:To do');
        await app.chooseMenuItem('Unpin');
        // Unpinned and still open, it's in Open: one row, with a tab's menu.
        expect(await menuOfApp(app, (l) => l.includes('Close'))).toEqual([
            'Close',
            'Close Others',
            'Pin',
            'Open the Last Closed Tab',
        ]);
        expect(app.count('text:To do')).toBe(1);
        // Pin from there moves it back up: still one row, with the app's own menu again.
        await app.rightClick('text:To do');
        await app.chooseMenuItem('Pin');
        await menuOfApp(app, (l) => l.includes('Put on a dashboard'));
        expect(app.count('text:To do')).toBe(1);
    });
});
