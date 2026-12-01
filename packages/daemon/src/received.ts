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

/**
 * Checks images an app posted and keeps them in the workspace; throws why when one can't go: too
 * many, too big, empty, or not the image its type says.
 */
export const keepPosted = async (
    workspace: string,
    images: ReadonlyArray<{
        readonly type: ImageType;
        readonly data: string;
        readonly name?: string | undefined;
    }>,
): Promise<ReadonlyArray<KeptImage>> => {
    if (images.length > MOST_IMAGES)
        throw new Error(`That's ${images.length} images; a message takes up to ${MOST_IMAGES}.`);
    const checked = images.map((image, i) => {
        const name = image.name?.trim() || `image-${i + 1}.${image.type.slice('image/'.length)}`;
        const data = Buffer.from(image.data, 'base64');
        if (data.byteLength === 0) throw new Error(`${name} is empty.`);
        if (data.byteLength > MOST_IMAGE_BYTES)
            throw new Error(
                `${name} is ${Math.round(data.byteLength / 1048576)} MB; an image may be up to 20 MB.`,
            );
        if (!isImage(image.type, data))
            throw new Error(`${name} isn't a ${IMAGE_NAMES[image.type]} image.`);
        return { name, data, type: image.type };
    });
    return Promise.all(
        checked.map(async ({ name, data, type }) => ({
            path: await saveReceived(workspace, name, data),
            type,
        })),
    );
};

/** Where the images an item carries are kept, for the agent: it sees them, and may need the files. */
export const describeImages = (images: ReadonlyArray<KeptImage>) =>
    images.length
        ? `\n\n(${images.length === 1 ? 'The image' : `The ${images.length} images`} you can see came with it, saved on this machine:\n${images.map((image) => `- ${image.path}`).join('\n')})`
        : '';
