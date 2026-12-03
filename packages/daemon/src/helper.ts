import { isCompiled } from '@sedge-hq/core';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/*
 * sedge's helper on macOS (packages/daemon/helper/main.m, built by scripts/helper.ts): a small app
 * beside the sedge binary. From source there's one only after `bun scripts/helper.ts`.
 */
const PROGRAM = join('Contents', 'MacOS', 'sedge-helper');

/** The helper app, if this sedge has one. */
export const helperApp = (exe = process.execPath, compiled = isCompiled()): string | undefined => {
    if (process.platform !== 'darwin') return undefined;
    const app = compiled
        ? join(dirname(exe), 'Sedge.app')
        : join(import.meta.dirname, '../../../dist/helper/Sedge.app');
    return existsSync(join(app, PROGRAM)) ? app : undefined;
};

/**
 * The program that shows notifications. The desktop app's own sedge uses the copy in the app, whose
 * notifications are the app's: one permission for both, and pressing one opens the app.
 */
export const notifyProgram = (
    exe = process.execPath,
    compiled = isCompiled(),
): string | undefined => {
    const desktop = /^(.+\.app)\/Contents\/Resources\/sedge\/[^/]+$/.exec(exe)?.[1];
    const own = desktop && join(desktop, PROGRAM);
    if (own && existsSync(own)) return own;
    const app = helperApp(exe, compiled);
    return app && join(app, PROGRAM);
};
