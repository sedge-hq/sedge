// The workflow canvas with the mouse, as the user uses it (canvas-test-app.tsx: the canvas alone,
// with a sample workflow): steps move where they're dragged, a wire drawn from an output onto a
// step connects them (or from an input back to the step before), and one dropped on empty space asks
// for a step to put there, wired.
import { describe, expect, open, test } from 'nsh/test';

const desktop = { platform: 'macos', width: 1200, height: 800 } as const;

/** The middle of what `selector` names, from its layout. */
const middle = (app: Awaited<ReturnType<typeof open>>, selector: string) => {
    const l = app.layout(selector);
    if (!l) throw new Error(`${selector} isn't on screen`);
    return { x: l.x + l.width / 2, y: l.y + l.height / 2 };
};

describe('the workflow canvas', () => {
    test('gives a narrow window to the graph, with settings one click away', async () => {
        const app = await open('../../canvas-test-app.tsx', {
            ...desktop,
            width: 580,
            height: 600,
        });
        await app.waitFor('text:Canvas');
        expect(app.layout('id:workflow-board')!.width).toBeGreaterThan(550);
        expect(app.layout('id:workflow-on')!.height).toBeLessThan(32);
        expect(app.layout('id:workflow-automatic')!.height).toBeLessThan(32);
        await app.press('id:step:how');
        await app.waitFor('text:Insert value');
        expect(app.layout('text:Save')!.y).toBeLessThan(44);
        await app.press('text:Canvas');
        await app.waitFor('id:step:how');
        const before = middle(app, 'id:step:how');
        await app.drag('id:step:how', { x: -62, y: -36 });
        const after = middle(app, 'id:step:how');
        expect(after.x).toBeLessThan(before.x - 16);
        await app.press('text:Step');
        await app.waitFor('text:Insert value');
        await app.press('text:Canvas');
        expect(middle(app, 'id:step:how')).toEqual(after);
    });

    test('moves a step where the mouse drags it', async () => {
        const app = await open('../../canvas-test-app.tsx', desktop);
        const before = app.layout('id:step:how')!;
        await app.drag('id:step:how', { x: 150, y: -60 });
        const after = app.layout('id:step:how')!;
        // The canvas may be zoomed to fit: it moved right and up, by the drag at its scale.
        expect(after.x).toBeGreaterThan(before.x + 40);
        expect(after.y).toBeLessThan(before.y - 15);
        // And it's the one selected: its settings show beside the canvas.
        expect(app.texts()).toContain('Decide');
    });

    test('wires an output to the step it is dropped on', async () => {
        const app = await open('../../canvas-test-app.tsx', desktop);
        const from = middle(app, 'id:port:ask:next');
        const to = middle(app, 'id:step:how');
        await app.drag('id:port:ask:next', { x: to.x - from.x, y: to.y - from.y });
        // The agent step's settings list where it goes on to.
        await app.press('id:step:ask');
        expect(app.texts()).toContain('next → how');
    });

    test('wires back from an input to the step dropped on, as a loop does', async () => {
        const app = await open('../../canvas-test-app.tsx', desktop);
        // From the decision's input, back to the agent step: its next isn't wired yet, so next.
        const from = middle(app, 'id:input:how');
        const to = middle(app, 'id:step:ask');
        await app.drag('id:input:how', { x: to.x - from.x, y: to.y - from.y });
        await app.press('id:step:ask');
        expect(app.texts()).toContain('next → how');
    });

    test("inserts an earlier step's output into a later step's text", async () => {
        const app = await open('../../canvas-test-app.tsx', desktop);
        const from = middle(app, 'id:port:ask:next');
        const to = middle(app, 'id:step:how');
        await app.drag('id:port:ask:next', { x: to.x - from.x, y: to.y - from.y });
        await app.press('id:step:how');
        await app.press('text:Insert value');
        // What the decision can read: the event, the step before, and the agent step by name.
        await app.waitFor('text:Insert a value');
        expect(app.texts()).toContain('The step before');
        await app.press("text:ask's output");
        // The question now reads the agent's answer; the step shows it.
        expect(app.texts()).toContain('Worth a reply?{{ask}}');
        expect(app.layout('id:port:how:unsure')).toBeTruthy();
    });

    test('asks which step to add when a wire is dropped on empty space, and wires it', async () => {
        const app = await open('../../canvas-test-app.tsx', desktop);
        await app.drag('id:port:ask:failed', { x: 260, y: 0 });
        // The chooser of steps opens; a Start can't take a wire, so it isn't offered.
        await app.waitFor('text:Tell me');
        expect(app.texts()).not.toContain("a signal's events, or on a schedule");
        await app.press('text:Tell me');
        await app.waitFor('id:step:notify');
        await app.press('id:step:ask');
        expect(app.texts()).toContain('failed → notify');
    });
});
