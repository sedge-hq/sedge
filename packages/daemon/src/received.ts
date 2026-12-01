import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

/** The most a file that comes in may be: Telegram's bots get 20 MB, so this is room enough. */
export const MOST_RECEIVED = 50 * 1024 * 1024;

/**
 * Keeps a file that came in (from a channel, a signal or an app) in the workspace, where runs read
 * it: `received/<date>/<random>-<name>`, readable only by you.
 */
export const saveReceived = async (workspace: string, fileName: string, data: Uint8Array) => {
    if (data.byteLength > MOST_RECEIVED) {
        throw new Error(
            `${fileName} is ${Math.round(data.byteLength / 1048576)} MB; sedge keeps files up to 50 MB.`,
        );
    }
    const dir = join(workspace, 'received', new Date().toISOString().slice(0, 10));
    await mkdir(dir, { recursive: true });
    const safe =
        basename(fileName)
            .replace(/[^\w.\- ]+/g, '_')
            .slice(-120) || 'file';
    const path = join(dir, `${randomBytes(3).toString('hex')}-${safe}`);
    await writeFile(path, data, { mode: 0o600 });
    return path;
};

/** Image types models take, with the bytes each file starts with. */
export const IMAGE_TYPES = {
    'image/png': [[0x89, 0x50, 0x4e, 0x47]],
    'image/jpeg': [[0xff, 0xd8, 0xff]],
    'image/gif': [[0x47, 0x49, 0x46, 0x38]],
    // RIFF....WEBP: checked as RIFF here and WEBP at 8 below.
    'image/webp': [[0x52, 0x49, 0x46, 0x46]],
} as const satisfies Record<string, ReadonlyArray<ReadonlyArray<number>>>;

export type ImageType = keyof typeof IMAGE_TYPES;

const IMAGE_NAMES: Record<ImageType, string> = {
    'image/png': 'PNG',
    'image/jpeg': 'JPEG',
    'image/gif': 'GIF',
    'image/webp': 'WebP',
};

/** The most images one message may carry, and the most each may be. */
export const MOST_IMAGES = 20;
export const MOST_IMAGE_BYTES = 20 * 1024 * 1024;

/** Whether `data` really is an image of `type`, by its first bytes. */
export const isImage = (type: ImageType, data: Uint8Array) =>
    IMAGE_TYPES[type].some((magic) => magic.every((byte, i) => data[i] === byte)) &&
    (type !== 'image/webp' ||
        String.fromCharCode(data[8] ?? 0, data[9] ?? 0, data[10] ?? 0, data[11] ?? 0) === 'WEBP');

/** An image kept for an inbox item: where it is and what it is. */
export interface KeptImage {
    readonly path: string;
    readonly type: string;
}

/**
 * The images an inbox item carries, as a model takes them. One that's gone since (you deleted it)
 * is left out and named in `missing`, so the run says so rather than failing.
 */
export const loadImages = async (images: ReadonlyArray<KeptImage> | null | undefined) => {
    const loaded: Array<{ readonly data: string; readonly mimeType: string }> = [];
    const missing: Array<string> = [];
    for (const image of images ?? []) {
        const data = await readFile(image.path).catch(() => undefined);
        if (data) loaded.push({ data: data.toString('base64'), mimeType: image.type });
        else missing.push(image.path);
    }
    return { loaded, missing };
};

/** A file an app posts with a message: an image the model sees, or a PDF it reads. */
export interface PostedFile {
    readonly type: ImageType | 'application/pdf';
    /** Its bytes, as base64. */
    readonly data: string;
    readonly name?: string | undefined;
}

/** The most files one message may carry, a PDF may be, and PDF text goes in the message. */
export const MOST_FILES = 20;
export const MOST_PDF_BYTES = MOST_RECEIVED;
export const MOST_PDF_TEXT = 200_000;

/** A page with fewer characters than this is a picture of one (a scan): the model sees its images. */
const SCANNED = 20;

/** A PDF's text by page, and the images of its pages that have none (a scan, a picture). */
export const readPdf = async (data: Uint8Array) => {
    const { extractImages, extractText, getDocumentProxy, inspectPages } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(data));
    try {
        const { pages: inspected } = await inspectPages(pdf);
        const { text } = await extractText(pdf, { mergePages: false });
        const pages = await Promise.all(
            text.map(async (pageText, i) => ({
                number: i + 1,
                text: pageText.trim(),
                images:
                    inspected[i]!.textLength < SCANNED && inspected[i]!.imageCount > 0
                        ? (await extractImages(pdf, i + 1, { format: 'png' })).map(
                              (image) => image.data,
                          )
                        : [],
            })),
        );
        return pages;
    } finally {
        await pdf.loadingTask.destroy();
    }
};

/**
 * Checks the files an app posted, keeps them in the workspace and says what the agent gets: the
 * images it sees (a PDF's scanned pages among them) and text for the message (a PDF's text, and
 * where everything is kept). Throws why when a file can't go: too many, too big, empty, not what
 * its type says, or a PDF that can't be read. Nothing is kept from a message that can't go.
 */
export const keepPosted = async (
    workspace: string,
    files: ReadonlyArray<PostedFile>,
): Promise<{ readonly images: ReadonlyArray<KeptImage>; readonly text: string }> => {
    if (files.length > MOST_FILES)
        throw new Error(`That's ${files.length} files; a message takes up to ${MOST_FILES}.`);
    const checked = await Promise.all(
        files.map(async (file, i) => {
            const isPdf = file.type === 'application/pdf';
            const name =
                file.name?.trim() ||
                (isPdf ? `document-${i + 1}.pdf` : `image-${i + 1}.${file.type.slice(6)}`);
            const data = Buffer.from(file.data, 'base64');
            if (data.byteLength === 0) throw new Error(`${name} is empty.`);
            const most = isPdf ? MOST_PDF_BYTES : MOST_IMAGE_BYTES;
            if (data.byteLength > most)
                throw new Error(
                    `${name} is ${Math.round(data.byteLength / 1048576)} MB; ${isPdf ? 'a PDF' : 'an image'} may be up to ${most / 1048576} MB.`,
                );
            if (file.type === 'application/pdf') {
                if (data.subarray(0, 5).toString('latin1') !== '%PDF-')
                    throw new Error(`${name} isn't a PDF.`);
                const pages = await readPdf(data).catch((error: unknown) => {
                    throw new Error(
                        `${name} can't be read: ${error instanceof Error ? error.message : String(error)}`,
                    );
                });
                return { kind: 'pdf' as const, name, data, pages };
            }
            if (!isImage(file.type, data))
                throw new Error(`${name} isn't a ${IMAGE_NAMES[file.type]} image.`);
            return { kind: 'image' as const, name, data, type: file.type };
        }),
    );

    const images: Array<KeptImage> = [];
    const parts: Array<string> = [];
    let textLeft = MOST_PDF_TEXT;
    for (const file of checked) {
        const path = await saveReceived(workspace, file.name, file.data);
        if (file.kind === 'image') {
            images.push({ path, type: file.type });
            continue;
        }
        const notes: Array<string> = [];
        const shownPages: Array<string> = [];
        const unshown: Array<number> = [];
        for (const page of file.pages) {
            if (page.text) shownPages.push(`--- page ${page.number} ---\n${page.text}`);
            for (const [n, png] of page.images.entries()) {
                if (images.length >= MOST_IMAGES) {
                    if (!unshown.includes(page.number)) unshown.push(page.number);
                    continue;
                }
                const base = file.name.replace(/\.pdf$/i, '');
                const suffix = page.images.length > 1 ? `-${n + 1}` : '';
                images.push({
                    path: await saveReceived(
                        workspace,
                        `${base}-page-${page.number}${suffix}.png`,
                        png,
                    ),
                    type: 'image/png',
                });
            }
        }
        const scanned = file.pages.filter((page) => page.images.length > 0).map((p) => p.number);
        if (scanned.length)
            notes.push(
                scanned.length === file.pages.length
                    ? `${file.pages.length === 1 ? 'Its page is a picture' : 'Its pages are pictures'} with no text: you see ${file.pages.length === 1 ? 'it as an image' : 'them as images'}.`
                    : `${scanned.length === 1 ? `Page ${scanned[0]} is a picture` : `Pages ${scanned.join(', ')} are pictures`} with no text: you see ${scanned.length === 1 ? 'it as an image' : 'them as images'}.`,
            );
        if (unshown.length)
            notes.push(
                `${unshown.length === 1 ? `Page ${unshown[0]} wasn't` : `Pages ${unshown.join(', ')} weren't`} shown: a message carries up to ${MOST_IMAGES} images.`,
            );
        let text = shownPages.join('\n\n');
        if (text.length > textLeft) {
            const full = await saveReceived(workspace, `${file.name}.txt`, Buffer.from(text));
            text = text.slice(0, Math.max(0, textLeft));
            notes.push(`Its text is cut short here; all of it is in ${full}.`);
        }
        textLeft -= text.length;
        if (!text && !scanned.length) notes.push('It has no text or pictures to show.');
        parts.push(
            `<file name="${file.name.replaceAll('"', "'")}" pages="${file.pages.length}" path="${path}">\n${text}${notes.length ? `\n\n(${notes.join(' ')})` : ''}\n</file>`,
        );
    }
    return {
        images,
        text: `${parts.length ? `\n\n${parts.join('\n\n')}` : ''}${describeImages(images)}`,
    };
};
/** Where the images an item carries are kept, for the agent: it sees them, and may need the files. */
export const describeImages = (images: ReadonlyArray<KeptImage>) =>
    images.length
        ? `\n\n(${images.length === 1 ? 'The image' : `The ${images.length} images`} you can see came with it, saved on this machine:\n${images.map((image) => `- ${image.path}`).join('\n')})`
        : '';
