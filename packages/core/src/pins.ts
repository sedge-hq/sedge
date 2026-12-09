/**
 * Versions sedge pins of what it ships from others: ui-sdk (the desktop app's apps, and its skill)
 * and agent-browser (the browser sedge drives, and its skill). Change one and run
 * `bun scripts/vendor-skills.ts`; for agent-browser, also its checksums in browser.ts.
 */
export const UI_SDK_VERSION = '0.1.0-beta.24';
export const AGENT_BROWSER_VERSION = '0.45.0';
/** shadcn/ui, whose skill sedge ships (from its repository at this release) for apps built with the app SDK. */
export const SHADCN_VERSION = '4.24.1';
/**
 * ghostty-web (libghostty's terminal as WebAssembly), which draws the desktop app's terminal panel.
 * Change it, then run `bun apps/desktop/scripts/terminal.ts`.
 */
export const GHOSTTY_WEB_VERSION = '0.4.0';
/**
 * Ghostty, which draws the desktop app's terminal on macOS (its embedding library, libghostty,
 * built by `bun apps/desktop/scripts/ghostty.ts`), and the Zig it builds with. libghostty's
 * embedding API isn't a stable one: after changing these, read `ghostty.h` again against
 * `apps/desktop/ext/sedge-native/src/ghostty/imp.rs` (its tests check the sizes).
 */
export const GHOSTTY_VERSION = '1.4.0';
export const GHOSTTY_COMMIT = 'ce787fc18a7782e81585beb63f0d905ccaf69284';
export const GHOSTTY_ZIG = {
    version: '0.17.0',
    sha256: {
        'aarch64-macos': 'b607e9b9234790a008116ae5bdb71c6243b84b9fb42a53a9e70fde41c06c536a',
        'x86_64-macos': '4f9a1c5269aa17ebda5e6d3c2b89d6cbf36f7d2b22a0306e9ab98f25f95529c6',
    },
} as const;
