// Attachments: images go to the model as images (pi's RPC `prompt` takes `images: [{ type:
// "image", data: <base64>, mimeType }]` and resizes them itself to its model's limits, 2000 px
// and 4.5 MB by default); text and code files go in the message as pi's CLI puts `@file`
// arguments, `<file name="…">…</file>`; anything else gets a chip saying why it can't be sent.
// They come from the "+" picker, a drop on the composer or the chat, or a paste (a screenshot,
// files copied in Finder, or text too long to keep in the box).
import fs from 'fs/promises';
import { Paths } from 'sedge-native';
import { config } from './config';
import { appDir } from './projects';
import { sedgeRun } from './run';

export type Attachment = {
    id: string;
    name: string;
    size: number;
    mimeType: string;
    kind: 'image' | 'text' | 'pdf' | 'unsupported';
    /** Base64, for images. */
    data?: string;
    /** For text files. */
    text?: string;
    /** Why it can't be sent. */
    problem?: string;
    /** A PDF as read here (pdf/extract.ts, unpdf): its pages' text, and the scanned pages' images. */
    pdf?: {
        pages: number;
        text: Array<{ page: number; text: string }>;
        images: Array<{ page: number; data: string }>;
    };
};

/** pi reads these image types (utils/mime.ts). */
const IMAGES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'];
const TEXT_EXT =
    /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|toml|ini|xml|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|zsh|bash|fish|sql|graphql|proto|lua|r|pl|ex|exs|erl|hs|ml|scala|clj|vue|svelte|astro|env|gitignore|dockerfile|makefile|log|diff|patch)$/i;
const EXT_MIME: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    pdf: 'application/pdf',
    heic: 'image/heic',
};

/** Limits: images are scaled down by pi, so this only stops absurd files; text goes in the prompt. */
export const LIMITS = {
    imageBytes: 20 * 1024 * 1024,
    pdfBytes: 50 * 1024 * 1024,
    images: 20,
    files: 20,
    textBytes: 256 * 1024,
    totalText: 1024 * 1024,
    pasteAsFile: 6000,
};

/** Reads a PDF with `sedge read-pdf` (unpdf, as the daemon reads posted PDFs): text per page, scans as PNG. */
async function readPdf(bytes: Uint8Array): Promise<NonNullable<Attachment['pdf']>> {
    const tmp = `${appDir}${config.sep}.pdf-${Date.now()}.pdf`;
    await fs.writeFile(tmp, bytes);
    try {
        const r = await sedgeRun(['read-pdf', tmp], 120_000);
        if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').pop() || "couldn't read it");
        const out = JSON.parse(r.stdout) as {
            pages: Array<{ number: number; text: string; images: string[] }>;
        };
        return {
            pages: out.pages.length,
            text: out.pages.map((p) => ({ page: p.number, text: p.text })),
            images: out.pages.flatMap((p) => p.images.map((data) => ({ page: p.number, data }))),
        };
    } finally {
        await fs.unlink(tmp).catch(() => undefined);
    }
}

let seq = 0;
const id = () => `a${Date.now().toString(36)}${++seq}`;
export const sizeWords = (n: number) =>
    n < 1024
        ? `${n} B`
        : n < 1024 * 1024
          ? `${Math.round(n / 1024)} KB`
          : `${(n / 1024 / 1024).toFixed(1)} MB`;

function base64(bytes: Uint8Array) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
        out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
}

/** Whether these bytes read as text: no control bytes but tab, newline, return, form feed, escape. */
function looksText(bytes: Uint8Array) {
    const head = bytes.subarray(0, 8000);
    for (const b of head)
        if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c && b !== 0x1b)
            return false;
    return true;
}
/** Kinds that are never text, whatever their first bytes say. */
const BINARY_EXT =
    /\.(zip|gz|tgz|bz2|xz|7z|rar|tar|dmg|pkg|iso|exe|dll|so|dylib|bin|class|jar|wasm|mp3|mp4|mov|m4a|wav|avi|mkv|doc|docx|xls|xlsx|ppt|pptx|key|pages|numbers|sqlite|db)$/i;

function classify(name: string, type: string) {
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const mime = type || EXT_MIME[ext] || '';
    return { ext, mime };
}

/** From bytes: a picked, dropped or pasted file. */
export async function fromBytes(
    name: string,
    type: string,
    bytes: Uint8Array,
): Promise<Attachment> {
    const { ext, mime } = classify(name, type);
    const base = {
        id: id(),
        name,
        size: bytes.length,
        mimeType: mime || 'application/octet-stream',
    };
    if (IMAGES.includes(mime)) {
        if (bytes.length > LIMITS.imageBytes)
            return {
                ...base,
                kind: 'unsupported',
                problem: `Too big to send (${sizeWords(bytes.length)}; images up to ${sizeWords(LIMITS.imageBytes)}).`,
            };
        return { ...base, kind: 'image', data: base64(bytes) };
    }
    if (mime === 'application/pdf') {
        if (bytes.length > LIMITS.pdfBytes)
            return {
                ...base,
                kind: 'unsupported',
                problem: `Too big to send (${sizeWords(bytes.length)}; PDFs up to ${sizeWords(LIMITS.pdfBytes)}).`,
            };
        try {
            return { ...base, kind: 'pdf', data: base64(bytes), pdf: await readPdf(bytes) };
        } catch (e) {
            return {
                ...base,
                kind: 'unsupported',
                problem: `Couldn't read this PDF: ${String(e).replace(/^Error: /, '')}`,
            };
        }
    }
    if (mime.startsWith('image/'))
        return {
            ...base,
            kind: 'unsupported',
            problem: `${ext.toUpperCase() || 'This'} images can't be sent; PNG, JPEG, GIF, WebP and BMP can.`,
        };
    if (
        !BINARY_EXT.test(name) &&
        (mime.startsWith('text/') ||
            TEXT_EXT.test(name) ||
            mime === 'application/json' ||
            looksText(bytes))
    ) {
        if (bytes.length > LIMITS.textBytes)
            return {
                ...base,
                kind: 'unsupported',
                problem: `Too long to send (${sizeWords(bytes.length)}; text files up to ${sizeWords(LIMITS.textBytes)}). Mention it with @ instead and sedge reads what it needs.`,
            };
        return {
            ...base,
            kind: 'text',
            mimeType: mime || 'text/plain',
            text: new TextDecoder().decode(bytes).replace(/^﻿/, ''),
        };
    }
    return {
        ...base,
        kind: 'unsupported',
        problem: `.${ext || 'this kind of'} files can't be sent: chats take text and images.`,
    };
}

export async function fromFile(file: File) {
    return fromBytes(file.name, file.type, await file.bytes());
}

/** From a path (files copied in Finder, or dropped without their bytes): read through a child. */
export async function fromPath(path: string): Promise<Attachment> {
    const name = path.split('/').pop() ?? path;
    const size = Paths.size(path) ?? 0;
    const cap = Math.max(LIMITS.imageBytes, LIMITS.textBytes) + 1;
    if (size > cap)
        return fromBytes(name, '', new Uint8Array(0)).then((a) => ({
            ...a,
            size,
            kind: 'unsupported',
            problem: `Too big to send (${sizeWords(size)}).`,
        }));
    return fromBytes(name, '', Paths.readBytes(path, cap) ?? new Uint8Array(0));
}

/** Dropped or pasted files: their bytes when NSH read them, else read from their path (folders skipped). */
export async function readDropped(e: {
    files?: Array<{ file: File | null; name: string; type: string; size: number; status?: string }>;
    uris?: string[];
}): Promise<Attachment[]> {
    const out: Attachment[] = [];
    const read = new Set<string>();
    for (const f of e.files ?? []) {
        read.add(f.name);
        if (f.file && f.status !== 'tooLarge') out.push(await fromFile(f.file));
        else
            out.push({
                id: id(),
                name: f.name,
                size: f.size,
                mimeType: f.type,
                kind: 'unsupported',
                problem: `Too big to send (${sizeWords(f.size)}).`,
            });
    }
    for (const u of (e.uris ?? []).filter((u) => u.startsWith('file:'))) {
        const path = decodeURIComponent(u.replace(/^file:\/\//, '')).replace(/\/$/, '');
        if (read.has(path.split('/').pop()!)) continue;
        if (Paths.isDir(path)) continue;
        out.push(await fromPath(path));
    }
    return out;
}

/** Pasted text too long for the box: kept as a text attachment. */
export function fromText(text: string): Attachment {
    const lines = text.replace(/\n+$/, '').split('\n').length;
    return {
        id: id(),
        name: `Pasted text (${lines} line${lines === 1 ? '' : 's'})`,
        size: new TextEncoder().encode(text).length,
        mimeType: 'text/plain',
        kind: 'text',
        text,
    };
}

/** What the message carries: the text with each text file after it, and the images. */
export function toPrompt(text: string, list: Attachment[]) {
    const q = (s: string) => s.replace(/"/g, "'");
    const blocks: string[] = [];
    const images: Array<{ type: 'image'; data: string; mimeType: string }> = [];
    for (const a of list) {
        if (a.kind === 'text') blocks.push(`<file name="${q(a.name)}">\n${a.text}\n</file>`);
        if (a.kind === 'image')
            (blocks.push(`<file name="${q(a.name)}"></file>`),
                images.push({ type: 'image', data: a.data!, mimeType: a.mimeType }));
        if (a.kind === 'pdf' && a.pdf) {
            // Its text like an @file, page by page; pages that are only a picture go as images.
            const pages = a.pdf.text.map((p) =>
                p.text
                    ? `[page ${p.page}]\n${p.text}`
                    : `[page ${p.page}: no text${a.pdf!.images.some((i) => i.page === p.page) ? ', sent as an image' : ''}]`,
            );
            blocks.push(
                `<file name="${q(a.name)}" pages="${a.pdf.pages}">\n${pages.join('\n\n')}\n</file>`,
            );
            for (const img of a.pdf.images)
                images.push({ type: 'image', data: img.data, mimeType: 'image/png' });
        }
    }
    return {
        message: [text, ...blocks].filter(Boolean).join('\n\n'),
        images: images.slice(0, LIMITS.images),
    };
}

/** What a background conversation's Post carries: images and PDFs as files (the daemon reads them). */
export const POST_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];
export function toPost(text: string, list: Attachment[]) {
    const files = list
        .filter((a) => POST_TYPES.includes(a.mimeType) && a.data)
        .slice(0, LIMITS.files)
        .map((a) => ({ type: a.mimeType, data: a.data!, name: a.name }));
    const blocks = list
        .filter((a) => a.kind === 'text')
        .map((f) => `<file name="${f.name.replace(/"/g, "'")}">\n${f.text}\n</file>`);
    return { text: [text, ...blocks].filter(Boolean).join('\n\n'), files };
}

/** Why a set can't be sent as it is, if it can't. */
export function problemWith(list: Attachment[]) {
    const images =
        list.filter((a) => a.kind === 'image').length +
        list.reduce((n, a) => n + (a.pdf?.images.length ?? 0), 0);
    if (images > LIMITS.images)
        return `Up to ${LIMITS.images} images a message; remove ${images - LIMITS.images}.`;
    const text = list.filter((a) => a.kind === 'text').reduce((n, a) => n + a.size, 0);
    if (text > LIMITS.totalText)
        return `The text files add up to ${sizeWords(text)}; up to ${sizeWords(LIMITS.totalText)} a message.`;
    return null;
}

/** A sent message's text split back into what was typed and the files that went with it. */
export function splitSent(message: string): { text: string; files: string[] } {
    const files: string[] = [];
    const text = message
        .replace(
            /\n*<file name="([^"]*)">[\s\S]*?<\/file>/g,
            (_m, name: string) => (files.push(name), ''),
        )
        // pi's notes on images it scaled down ("[Image: original 3000x3000, displayed at 2000x2000. …]").
        .replace(/\n*\[Image: [^\]]*\]/g, '')
        .trim();
    return { text, files };
}
