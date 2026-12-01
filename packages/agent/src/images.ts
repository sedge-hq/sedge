import type { ImageProcessor } from '@earendil-works/pi-durable/tools';
import { isCompiled } from '@sedge-hq/core';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * The WebAssembly pi-durable's image processor (Photon) runs on, as the release build ships it
 * beside the binary: a single-file binary can't resolve the package. pi's own Photon (for the
 * TUI) is a different build of it, `photon_rs_bg.wasm`.
 */
export const PHOTON_WASM = 'photon-durable.wasm';

let loading: Promise<ImageProcessor | undefined> | undefined;

/**
 * Resizes and re-encodes images to what models take (2000 px, 4.5 MB by default), for the images
 * `read` returns and the ones that come with a message. `undefined` when Photon can't load: images
 * within the limits still go as they are, and larger ones are left out with a note.
 */
export const imageProcessor = (report?: (line: string) => void) =>
    (loading ??= (async () => {
        try {
            if (isCompiled()) {
                const { createPhotonImages } = await import('@earendil-works/pi-durable/images');
                const wasm = await readFile(join(dirname(process.execPath), PHOTON_WASM));
                return createPhotonImages(wasm);
            }
            const { createNodePhotonImages } =
                await import('@earendil-works/pi-durable/images/node');
            return await createNodePhotonImages();
        } catch (error) {
            report?.(
                `images: can't resize them (${error instanceof Error ? error.message : String(error)})`,
            );
            return undefined;
        }
    })());
