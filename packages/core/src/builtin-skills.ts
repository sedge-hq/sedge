import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCompiled } from './process';

/**
 * The skills sedge ships (its apps', ui-sdk's and agent-browser's): beside the binary in a release
 * (scripts/build.ts copies them), the repository's `skills/` from source. Handed to sedge's own
 * chats and the daemon's runs only, never written into pi's skills folder.
 */
export const builtinSkills = () =>
    isCompiled()
        ? join(dirname(process.execPath), 'skills')
        : resolve(dirname(fileURLToPath(import.meta.url)), '../../../skills');
