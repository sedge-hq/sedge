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

/** File search in pi. SHA-256 of the upstream release archives, including their licenses. */
export const SEARCH_TOOLS = {
    fd: {
        repo: 'sharkdp/fd',
        tag: 'v10.5.2',
        sha256: {
            'aarch64-apple-darwin':
                '81bf98a16d3d7230e4a9123fcede243d71ea31a577113476ed43f1cdf4773162',
            'aarch64-pc-windows-msvc':
                '0ee570ad513e6e1909642dbd79bf7177cf3457652e912c27726582c0f49df86e',
            'aarch64-unknown-linux-musl':
                '63ea52cb31586e6d98efa2f06d73d542f16c7d0c4af0f07b579aaf9714cf907a',
            'x86_64-apple-darwin':
                '0f02e6000a8c896cd254cf4dccc7da1e604e77a32c6783609eed5e4cb07785e3',
            'x86_64-pc-windows-msvc':
                '7edac75ef96b7e9a01ebb251a21ee86ea365a09adcfb865f1ec3346a906153b6',
            'x86_64-unknown-linux-musl':
                '7e2d07fa2b8807642aaec67b7e2972a9fbe4db26fcb340a7372392db42b26694',
        },
    },
    rg: {
        repo: 'BurntSushi/ripgrep',
        tag: '16.0.0',
        sha256: {
            'aarch64-apple-darwin':
                '5a145656d5067144001bfce6648767fd3254599aa736f1ffdb7fb907760b8ca1',
            'aarch64-pc-windows-msvc':
                '3302ede09745d33ca2b287bf3c6434c54cb35c3b408a7d3a265939961add5a1a',
            'aarch64-unknown-linux-musl':
                '374f1886be881e8e8683d7107278f7af1b6017fda75eb97de71f5783f42b0110',
            'x86_64-apple-darwin':
                'aa9183b0e0bfac03c5818895ad18b75001c402d230063898abfe5a58cd413caa',
            'x86_64-pc-windows-msvc':
                'f418ae83e63046a94a7b5f3a44bf3a169f66e689164856ecee02547131c73931',
            'x86_64-unknown-linux-musl':
                '54268ab4643c00a290a29b0086066d64b3f56236dd805ec64629a86f9bd29fd0',
        },
    },
} as const;
