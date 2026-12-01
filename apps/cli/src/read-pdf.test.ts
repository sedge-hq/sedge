import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runReadPdf } from './read-pdf';

/** A one-page PDF saying `text`, with a correct xref. */
const pdf = (text: string) => {
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        (() => {
            const body = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
            return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
        })(),
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    let out = '%PDF-1.4\n';
    const offsets = objects.map((object, i) => {
        const at = out.length;
        out += `${i + 1} 0 obj\n${object}\nendobj\n`;
        return at;
    });
    const xref = out.length;
    out += [
        'xref',
        `0 ${objects.length + 1}`,
        '0000000000 65535 f ',
        ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
        `trailer << /Size ${objects.length + 1} /Root 1 0 R >>`,
        'startxref',
        String(xref),
        '%%EOF',
    ].join('\n');
    return Buffer.from(out, 'latin1');
};

const run = async (file: string) => {
    const out: Array<string> = [];
    const err: Array<string> = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => void out.push(line));
    vi.spyOn(console, 'error').mockImplementation((line: string) => void err.push(line));
    process.exitCode = 0;
    await runReadPdf([file]);
    return { out: out.join('\n'), err: err.join('\n'), code: process.exitCode };
};

afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = 0;
});

describe('sedge read-pdf', () => {
    it("prints a PDF's text by page, for the desktop app to attach", async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-read-pdf-'));
        const file = join(dir, 'pump.pdf');
        await writeFile(file, pdf('The pump runs at dawn.'));
        const { out, code } = await run(file);
        expect(code).toBe(0);
        const { pages } = JSON.parse(out) as {
            pages: Array<{ number: number; text: string; images: Array<string> }>;
        };
        expect(pages).toHaveLength(1);
        expect(pages[0]!.number).toBe(1);
        expect(pages[0]!.text).toContain('The pump runs at dawn.');
        expect(pages[0]!.images).toEqual([]);
    });

    it("fails, saying so, on a file that isn't a PDF", async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-read-pdf-'));
        const file = join(dir, 'notes.pdf');
        await writeFile(file, 'just some notes');
        const { out, err, code } = await run(file);
        expect(code).toBe(1);
        expect(out).toBe('');
        expect(err).toMatch(/Couldn't read .*notes\.pdf/);
    });
});
