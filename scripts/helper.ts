import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/*
 * Builds sedge's helper app for macOS (packages/daemon/helper/main.m): notifications with sedge's
 * icon, and launchd jobs that aren't the desktop app's. scripts/build.ts puts it beside the macOS
 * binaries. To try it from source, build it into dist/helper, where `bun run sedge` finds it:
 *
 *   bun scripts/helper.ts
 */
const root = resolve(import.meta.dirname, '..');
export const HELPER = 'Sedge.app';
export const HELPER_PROGRAM = 'Contents/MacOS/sedge-helper';

const sh = async (cmd: Array<string>) => {
    const proc = Bun.spawn(cmd, { stdout: 'ignore', stderr: 'pipe' });
    const [code, err] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    if (code !== 0) throw new Error(`${cmd[0]} failed:\n${err}`);
};

const infoPlist = (id: string, version: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key><string>${id}</string>
    <key>CFBundleName</key><string>Sedge</string>
    <key>CFBundleDisplayName</key><string>Sedge</string>
    <key>CFBundleExecutable</key><string>sedge-helper</string>
    <key>CFBundleIconFile</key><string>AppIcon</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>${version}</string>
    <key>CFBundleVersion</key><string>${version}</string>
    <key>LSMinimumSystemVersion</key><string>13.0</string>
    <key>LSUIElement</key><true/>
</dict>
</plist>
`;

/** Builds the app, for both Mac architectures, into `dir`. It still needs signing. */
/**
 * Builds the helper app. `icon` is the app icon it shows (notifications, the Dock): a dev build's
 * is amber (apps/desktop/assets/icon-dev.png, icon-colour.png recoloured), so it's never taken for
 * the real one.
 */
export const buildHelper = async (
    dir: string,
    version: string,
    id = 'sh.sedge.helper',
    icon = join(root, 'apps/desktop/assets/icon-colour.png'),
) => {
    const app = join(dir, HELPER);
    await rm(app, { recursive: true, force: true });
    await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
    await mkdir(join(app, 'Contents/Resources'), { recursive: true });
    await Bun.write(join(app, 'Contents/Info.plist'), infoPlist(id, version));
    await sh([
        'clang',
        '-fobjc-arc',
        '-Os',
        '-Wall',
        '-Wextra',
        '-Werror',
        '-mmacosx-version-min=13.0',
        '-arch',
        'arm64',
        '-arch',
        'x86_64',
        '-framework',
        'AppKit',
        '-framework',
        'UserNotifications',
        join(root, 'packages/daemon/helper/main.m'),
        '-o',
        join(app, HELPER_PROGRAM),
    ]);
    const work = await mkdtemp(join(tmpdir(), 'sedge-helper-'));
    try {
        const icons = join(work, 'AppIcon.iconset');
        await mkdir(icons);
        for (const size of [16, 32, 128, 256, 512])
            for (const scale of [1, 2])
                await sh([
                    'sips',
                    '-z',
                    String(size * scale),
                    String(size * scale),
                    icon,
                    '--out',
                    join(icons, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`),
                ]);
        await sh(['iconutil', '-c', 'icns', icons, '-o', join(work, 'AppIcon.icns')]);
        await cp(join(work, 'AppIcon.icns'), join(app, 'Contents/Resources/AppIcon.icns'));
    } finally {
        await rm(work, { recursive: true, force: true });
    }
    return app;
};

/** An ad hoc signature: enough on the machine that built it. */
export const signAdHoc = (path: string, identifier?: string) =>
    sh([
        'codesign',
        '--force',
        '--sign',
        '-',
        ...(identifier ? ['--identifier', identifier] : []),
        path,
    ]);

if (import.meta.main) {
    const app = await buildHelper(
        join(root, 'dist/helper'),
        '0.0.0',
        'sh.sedge.helper.dev',
        join(root, 'apps/desktop/assets/icon-dev.png'),
    );
    await signAdHoc(app);
    console.log(app);
}
