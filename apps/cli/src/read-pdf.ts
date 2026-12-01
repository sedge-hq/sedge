import { readPdf } from '@sedge-hq/daemon';

/**
 * `sedge read-pdf <file>`: a PDF's text by page, and the images (PNG, base64) of the pages that
 * have no text (a scan), as JSON on stdout. The desktop app reads PDFs with it, the same way the
 * daemon reads posted ones, so the app needs no PDF library of its own. Not listed in the help.
 */
export const runReadPdf = async (args: ReadonlyArray<string>) => {
    const [file] = args;
    if (!file) {
        console.error('Usage: sedge read-pdf <file>');
        process.exitCode = 2;
        return;
    }
    try {
        const pages = await readPdf(new Uint8Array(await Bun.file(file).arrayBuffer()));
        console.log(
            JSON.stringify({
                pages: pages.map((page) => ({
                    number: page.number,
                    text: page.text,
                    images: page.images.map((image) => Buffer.from(image).toString('base64')),
                })),
            }),
        );
    } catch (error) {
        console.error(
            `Couldn't read ${file}: ${error instanceof Error ? error.message : String(error)}`,
        );
        process.exitCode = 1;
    }
};
