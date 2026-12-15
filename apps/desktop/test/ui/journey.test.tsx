import { describe, expect, open, test } from 'nsh/test';
import { FIRST_STEPS } from '../../../../packages/core/src/starters';

const entry = '../../journey-test-app.tsx';
describe('starting with sedge', () => {
    for (const platform of ['windows', 'linux', 'macos'] as const) {
        test(
            platform +
                ' lets you defer the model, set up background work, then open a draft on a short screen',
            async () => {
                const app = await open(entry, { platform, width: 760, height: 480 });
                await app.press('text:First run');
                await app.waitFor('text:Choose later');
                expect(app.count('label:Build a habit tracker')).toBe(0);
                expect(app.count('text:Back')).toBe(0);
                await app.press('text:Choose later');
                await app.waitFor('text:Keep things running');
                expect(app.count('label:Build a habit tracker')).toBe(0);
                await app.press('text:Continue');
                await app.waitFor('text:Start with a blank chat');
                const last = app.layout('label:Automate a routine')!;
                const button = app.layout('text:Start with a blank chat')!;
                expect(last.y + last.height).toBeLessThan(button.y);
                expect(button.y + button.height).toBeLessThan(480);
                await app.press('text:Back');
                await app.waitFor('text:Keep things running');
                await app.press('text:Continue');
                await app.press('label:Build a habit tracker');
                await app.waitFor('text:' + FIRST_STEPS[2].prompt);
                expect(app.count('text:Continue')).toBe(0);
            },
        );
    }
    test('the blank chat button opens the composer without inserting an example', async () => {
        const app = await open(entry, { platform: 'macos', width: 1160, height: 760 });
        await app.press('text:First run');
        await app.press('text:Choose later');
        await app.press('text:Continue');
        await app.press('text:Start with a blank chat');
        await app.waitFor('text:Empty message');
    });
    test('chat keeps model, agent and permissions visible while commands live under plus', async () => {
        const app = await open(entry, { platform: 'windows', width: 608, height: 510 });
        await app.press('text:Blank chat');
        await app.waitFor('text:Quick ▾');
        expect(app.count('text:Agents')).toBe(1);
        expect(app.count('label:Permissions · Runs freely')).toBe(1);
        expect(app.count('label:Choose a project')).toBe(1);
        expect(app.count('label:Reasoning · Medium')).toBe(1);
        expect(app.count('text:Commands')).toBe(0);
        await app.press('label:Attachments and chat options');
        await app.chooseMenuItem('Browse commands…');
    });
    test('activity stays beside the composer after the first text appears', async () => {
        const app = await open(entry, { platform: 'macos', width: 806, height: 490 });
        await app.press('text:Streaming');
        await app.waitFor('text:Writing a reply');
        const writing = app.layout('text:Writing a reply')!;
        const toolbar = app.layout('label:Attachments and chat options')!;
        expect(writing.y).toBeGreaterThan(0);
        expect(writing.y + writing.height).toBeLessThan(toolbar.y);
        expect(toolbar.y + toolbar.height).toBeLessThan(490);
        expect(app.count('text:↩ steer · ⌘↩ queue · esc stops')).toBe(1);
    });
    test('a run folds into one line and opens all the way down to the individual result', async () => {
        const app = await open(entry, { platform: 'macos', width: 840, height: 660 });
        await app.press('text:Activity');
        const summary = 'label:Read a file · Checked the manual';
        await app.waitFor(summary);
        expect(app.count('text:Read this on demand')).toBe(0);
        expect(app.count('label:read  notes.md')).toBe(0);
        await app.press(summary);
        await app.press('label:read  notes.md');
        await app.waitFor('text:Read this on demand');
        await app.press(summary);
        await app.waitUntil(() => app.count('text:Read this on demand') === 0);
    });
    test('a registered GitHub connection needs no app credentials and can be dismissed', async () => {
        const app = await open(entry, { platform: 'windows', width: 800, height: 600 });
        await app.press('text:Connect GitHub');
        await app.waitFor('text:Sign in to GitHub');
        expect(app.count('text:Client ID')).toBe(0);
        expect(app.count('text:Client secret')).toBe(0);
        expect(app.enabled('text:Sign in')).toBe(true);
        await app.press('text:Cancel');
        await app.waitUntil(() => app.count('text:Sign in to GitHub') === 0);
        await app.press('text:Show one-time code');
        await app.waitFor('text:ABCD-1234');
        expect(app.enabled('text:Copy code')).toBe(true);
        const cancel = app.layout('text:Cancel')!;
        expect(cancel.y + cancel.height).toBeLessThan(600);
    });
    test('Google sign-in offers Mail without asking for a developer registration', async () => {
        const app = await open(entry, { platform: 'macos', width: 930, height: 800 });
        await app.press('text:Connect Google');
        await app.waitFor('text:Continue with Google');
        expect(app.enabled('text:Continue with Google')).toBe(true);
        expect(app.count('text:Client ID')).toBe(0);
        expect(app.count('text:Desktop client secret')).toBe(0);
        await app.press('label:Mail');
        await app.waitFor('text:Continue with Google');
        expect(app.enabled('text:Continue with Google')).toBe(true);
        expect(app.count('text:Client ID')).toBe(0);
        expect(app.count('text:Desktop client secret')).toBe(0);
        await app.press('text:Advanced');
        await app.waitFor('text:Client ID');
        expect(app.count('text:Continue with Google')).toBe(0);
        expect(app.enabled('text:Sign in')).toBe(false);
        await app.press('text:Advanced');
        await app.waitFor('text:Continue with Google');
        expect(app.count('text:Client ID')).toBe(0);
    });

    test('a first agent starts from an editable purpose, with the saved name and actions in view', async () => {
        const app = await open(entry, { platform: 'windows', width: 740, height: 480 });
        await app.press('text:Add a helper');
        await app.waitFor('text:Create agent');
        expect(app.enabled('text:Create agent')).toBe(false);
        await app.type('label:Agent name', 'Week Ahead');
        await app.press('text:Planner');
        await app.waitFor('text:Saved as week-ahead');
        expect(app.enabled('text:Create agent')).toBe(true);
        await app.press('text:Editor');
        await app.waitFor('text:Saved as week-ahead');
        const button = app.layout('text:Create agent')!;
        expect(button.y + button.height).toBeLessThan(480);
        await app.press('text:Cancel');
        await app.press('text:Add a helper');
        await app.waitFor('text:Create agent');
        expect(app.enabled('text:Create agent')).toBe(false);
        await app.type('label:Agent name', 'main');
        await app.press('text:Planner');
        await app.waitFor('text:That name is taken. Try another one.');
        expect(app.enabled('text:Create agent')).toBe(false);
    });
    test('the package form accepts a pasted command and a quoted path without asking for a runtime', async () => {
        const app = await open(entry, { platform: 'windows', width: 740, height: 515 });
        await app.press('text:Set up server');
        await app.waitFor('text:Install and connect');
        expect(app.enabled('text:Install and connect')).toBe(false);
        await app.type(
            'label:Package name and any arguments',
            'npx -y @tools/server-notes "/My Notes"',
        );
        await app.press('text:Install and connect');
        await app.waitFor('text:notes · @tools/server-notes · /My Notes');
    });
    test('the server card shows its package, keeps it on Cancel and removes it only after review', async () => {
        const app = await open(entry, { platform: 'linux', width: 720, height: 520 });
        await app.press('text:Set up server');
        await app.type('label:Package name and any arguments', '@tools/server-notes "/My Notes"');
        await app.press('text:Install and connect');
        await app.waitFor('text:@tools/server-notes /My Notes');
        await app.press('text:Remove');
        await app.waitFor('text:Remove server');
        await app.press('text:Cancel');
        await app.waitUntil(() => app.count('text:Remove server') === 0);
        expect(app.count('text:Disconnected')).toBe(0);
        await app.press('text:Remove');
        await app.press('text:Remove server');
        await app.waitFor('text:Disconnected');
        expect(app.count('text:list_notes')).toBe(0);
    });
    test('inline approvals change just the chosen row in one press', async () => {
        const app = await open(entry, { platform: 'windows', width: 720, height: 480 });
        await app.press('text:Choose permissions');
        await app.press('label:New chats · Run freely');
        await app.waitFor('text:Chat allow · background ask');
        await app.press('label:Background work · Auto');
        await app.waitFor('text:Chat allow · background auto');
        await app.press('label:Background work · Run freely');
        await app.waitFor('text:Chat allow · background yolo');
        await app.press('label:New chats · Ask first');
        await app.waitFor('text:Chat ask · background yolo');
    });
    test('a second chat tab follows the first message and the name you give it', async () => {
        const app = await open(entry, { platform: 'macos', width: 1120, height: 820 });
        await app.press('text:Talk to Taylor');
        await app.press('label:New tab');
        await app.waitUntil(() => app.count('label:New chat') === 2);
        await app.press('text:Send a new request');
        await app.waitFor('text:Make a planting plan');
        await app.waitFor('label:Make a planting plan');
        await app.press('text:Name this chat');
        await app.waitFor('label:Spring garden');
        expect(app.count('label:New chat')).toBe(1);
        expect(app.count('label:Make a planting plan')).toBe(0);
    });
    test('switching conversations keeps the right agent, even after closing another tab', async () => {
        const app = await open(entry, { platform: 'macos', width: 1120, height: 720 });
        await app.press('text:Talk to Taylor');
        await app.waitFor('text:agent:Taylor');
        await app.press('text:Talk to Robin');
        await app.waitFor('text:agent:Robin');
        await app.press('label:Taylor');
        await app.waitFor('text:agent:Taylor');
        await app.hover('label:Robin');
        await app.waitFor('label:Close Robin');
        await app.press('label:Close Robin');
        await app.waitUntil(() => !app.count('label:Robin'));
        expect(app.count('text:agent:Taylor')).toBe(1);
    });
    test('the overflow menu switches to a tab outside the visible strip', async () => {
        const app = await open(entry, { platform: 'windows', width: 425, height: 500 });
        await app.press('text:Talk to Taylor');
        await app.press('text:Talk to Robin');
        await app.press('text:Open apps');
        await app.waitFor('label:All open tabs');
        await app.press('label:All open tabs');
        await app.chooseMenuItem('Taylor');
        await app.waitFor('text:agent:Taylor');
        await app.waitFor('label:Taylor');
    });
    test('shows setup in plain language and keeps the underlying commands optional', async () => {
        const app = await open(entry, { platform: 'windows', width: 740, height: 640 });
        await app.press('text:Loaded extension');
        await app.waitFor('text:Guided setup');
        await app.press('text:Skip for now');
        await app.waitFor('text:Loaded extension');
        expect(app.count('text:Set up Chrome')).toBe(0);
        await app.press('text:Loaded extension');
        await app.press('text:Local guide');
        await app.waitFor('text:Set up Chrome');
        expect(app.enabled('text:Authorize')).toBe(true);
        expect(app.count('text:Check connection')).toBe(1);
        expect(app.count('text:Sign in')).toBe(0);
        expect(app.count('text:/chrome onboard')).toBe(0);
        await app.press('text:Instructions and commands');
        await app.waitFor('text:/chrome onboard');
        expect(app.count('text:/other login')).toBe(0);
        await app.press('text:Hide instructions');
        await app.waitUntil(() => app.count('text:/chrome onboard') === 0);
    });
    test('a tools-only extension offers a first message without inventing a setup command', async () => {
        const app = await open(entry, { platform: 'linux', width: 740, height: 640 });
        await app.press('text:Reading list');
        await app.waitFor('text:Try in chat');
        expect(app.count('text:Due dates')).toBe(1);
        expect(app.count('text:List the next book returns.')).toBe(1);
        expect(app.count('text:Renew')).toBe(0);
        expect(app.count('text:Edit')).toBe(0);
        expect(app.count('text:Load in chat')).toBe(0);
        expect(app.count('text:Authorize')).toBe(0);
        expect(app.count('text:Check connection')).toBe(0);
    });
    test('a pasted package has direct actions, a visible trust notice and no extra review step', async () => {
        const app = await open(entry, { platform: 'macos', width: 760, height: 620 });
        await app.press('text:Search by source');
        await app.waitFor('text:npm:@sedge-qa/notes');
        await app.waitFor('text:Install');
        expect(app.enabled('text:Install')).toBe(true);
        expect(app.count('text:Details')).toBe(1);
        expect(app.count('text:Review')).toBe(0);
        expect(
            app.count('text:Extensions run code with your access. Install only ones you trust.'),
        ).toBe(1);
        await app.press('text:Clear');
        await app.waitUntil(() => app.count('text:npm:@sedge-qa/notes') === 0);
    });
});

describe('discovering signals', () => {
    test('the manual takes a low battery search to the right connector and keeps its event', async () => {
        const app = await open(entry, { platform: 'macos', width: 880, height: 680 });
        await app.press('text:Signal help');
        await app.waitFor('text:Low battery · This computer');
        await app.press('text:Show in Connectors');
        await app.waitUntil(() => app.count('text:Set up') === 1);
        expect(app.count('label:Battery')).toBe(0);
        await app.press('text:Set up');
        await app.waitFor('label:Choose events: Low battery');
        await app.waitFor('label:Battery');
    });

    test('a low battery alert only asks for the threshold, and switching to app changes asks for names', async () => {
        const app = await open(entry, { platform: 'windows', width: 760, height: 650 });
        await app.press('text:Find a signal');
        await app.type('label:Find a connector', 'low battery');
        await app.waitUntil(() => app.count('text:Set up') === 1);
        await app.press('text:Set up');
        await app.waitFor('label:Choose events: Low battery');
        await app.waitFor('label:Battery');
        expect(app.count('label:Apps')).toBe(0);
        await app.type('label:Battery', '15');
        expect(app.enabled('text:Connect')).toBe(true);
        await app.press('label:Choose events: Low battery');
        await app.press('text:App changes');
        await app.waitFor('label:Apps');
        expect(app.count('label:Battery')).toBe(0);
        expect(app.enabled('text:Connect')).toBe(false);
        await app.type('label:Apps', 'Zoom');
        expect(app.enabled('text:Connect')).toBe(true);
    });
    for (const platform of ['macos', 'windows', 'linux'] as const) {
        test(
            platform + ' can find an alert by task, open its setup and correct a setting',
            async () => {
                const app = await open(entry, {
                    platform,
                    width: platform === 'linux' ? 608 : 920,
                    height: 650,
                });
                await app.press('text:Find a signal');
                await app.waitFor('text:Weather forecast');
                await app.type('label:Find a connector', 'rain');
                await app.waitUntil(() => app.count('text:GitHub Actions') === 0);
                expect(app.count('text:Weather forecast')).toBe(1);
                expect(app.count('text:Set up')).toBe(1);
                await app.press('text:Set up');
                await app.waitFor('label:Location');
                expect(app.enabled('text:Connect')).toBe(false);
                await app.type('label:Location', '51.51, -0.13');
                expect(app.enabled('text:Connect')).toBe(true);
                await app.press('text:Send a fixed alert');
                await app.waitFor('label:Alert message');
                await app.waitFor(
                    'text:Saves your message in Inbox. No model or messaging app needed.',
                );
                expect(app.enabled('text:Connect')).toBe(false);
                expect(app.count('label:Instruction')).toBe(0);
                await app.type('label:Alert message', 'Take an umbrella.');
                expect(app.enabled('text:Connect')).toBe(true);
                await app.press('text:Ask sedge');
                await app.waitFor('label:Instruction');
                await app.type('label:Hours', 'invalid');
                expect(app.enabled('text:Connect')).toBe(false);
                await app.press('text:Cancel');
                await app.waitUntil(() => app.count('label:Location') === 0);
                await app.press('text:Set up');
                await app.waitFor('label:Location');
                expect(app.enabled('text:Connect')).toBe(false);
            },
        );
    }
});
