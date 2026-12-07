import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
    evalArgs,
    pageToPane,
    paneToPage,
    pickedMessage,
    pickScript,
    readPicked,
    viewportFor,
} from '../src/browser-pick';

describe("the Browser pane's page", () => {
    it('is sized to fill the pane, so there are no bars around it', () => {
        expect(viewportFor({ width: 1210.6, height: 803.2 })).toEqual({
            width: 1211,
            height: 803,
        });
        // Never smaller than a small phone, however narrow the pane.
        expect(viewportFor({ width: 120, height: 90 })).toEqual({ width: 320, height: 240 });
    });

    it('maps a point and a box between the pane and the page both ways', () => {
        const pane = { width: 1000, height: 800 };
        const frame = { width: 2000, height: 1000 };
        // Scaled by half and centred: 150 points of bars above and below.
        expect(paneToPage(pane, frame, 500, 400)).toEqual({ x: 1000, y: 500 });
        expect(paneToPage(pane, frame, 500, 100)).toBeNull();
        expect(pageToPane(pane, frame, { x: 200, y: 100, width: 400, height: 50 })).toEqual({
            x: 100,
            y: 200,
            width: 200,
            height: 25,
        });
    });
});

describe('picking on a page', () => {
    it('reads the element the page found, from plain or JSON output', () => {
        const found = {
            tag: 'button',
            selector: '#buy',
            text: 'Buy now',
            html: '<button id="buy">Buy now</button>',
            box: { x: 1, y: 2, width: 3, height: 4 },
        };
        const inner = JSON.stringify(found);
        expect(readPicked(JSON.stringify({ success: true, data: { result: inner } }))).toEqual(
            found,
        );
        expect(readPicked(JSON.stringify(inner))).toEqual(found);
        expect(readPicked('null')).toBeNull();
        expect(readPicked('not json')).toBeNull();
    });

    it('asks the page for the element at the point it was given', () => {
        const script = pickScript(12.4, 30.6);
        expect(script).toContain('document.elementFromPoint(12, 31)');
        // It's one expression the page can run: it compiles.
        expect(() => new Script(script)).not.toThrow();
        // It holds "…", which plain btoa refuses: it goes as UTF-8, and comes back whole.
        const [, , , encoded] = evalArgs(script);
        expect(
            new TextDecoder().decode(Uint8Array.from(atob(encoded!), (c) => c.charCodeAt(0))),
        ).toBe(script);
    });

    it('writes the picks and the comments for sedge, the ask first', () => {
        const text = pickedMessage(
            { url: 'https://example.com/shop', title: 'Shop' },
            [
                {
                    tag: 'button',
                    selector: '#buy',
                    text: 'Buy now',
                    html: '<button id="buy">Buy now</button>',
                    box: { x: 0, y: 0, width: 1, height: 1 },
                    comment: 'make this green',
                },
                {
                    tag: 'h1',
                    selector: 'main > h1',
                    text: 'Sale',
                    html: '<h1>Sale</h1>',
                    box: { x: 0, y: 0, width: 1, height: 1 },
                },
            ],
            'Restyle these to match the brand',
        );
        expect(text.split('\n')[0]).toBe('Restyle these to match the brand');
        expect(text).toContain('On “Shop” (https://example.com/shop), I picked these 2 elements:');
        expect(text).toContain('1. `#buy`: “Buy now”\n   make this green');
        expect(text).toContain('2. `main > h1`: “Sale”');
        expect(text).toContain('<h1>Sale</h1>');
    });
});
