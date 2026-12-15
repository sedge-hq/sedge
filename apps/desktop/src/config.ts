// Where sedge and the app's own data live, for this build. `build.gen.ts` (scripts/configure.ts)
// says which build: a release uses your sedge (~/.sedge, its socket and workspace, pi's own agent
// folder for logins and sessions, the `sedge` shipped inside the app); a dev build runs on a
// throwaway home with its own agent folder. It uses the CLI from source unless packaged with --sedge.
import process from 'process';
import { Paths } from 'sedge-native';
import { BUILD } from './build.gen';
import { appPaths, joinFor } from './paths';

const os = Paths.os();
const home = Paths.home() ?? '';
const join = joinFor(os);

/**
 * The app's own folder: NSH's data directory, the one nsh.json's `${dataDir}` grants (on Windows
 * %APPDATA%\sh.sedge.desktop). Writes anywhere else are refused.
 */
function dataDir(): string {
    try {
        const dir = (process as unknown as { dataDir?: string | null }).dataDir;
        if (dir) return dir;
    } catch {
        // Reported below.
    }
    console.error(
        'start: data directory failed: the host has none, so prefs, drafts and titles are not kept',
    );
    return Paths.data() ?? join(home, '.sedge-desktop');
}

const sedgeHome = BUILD.dev ? BUILD.sedgeHome : join(home, '.sedge');
const agentDir = BUILD.dev ? join(BUILD.sedgeHome, 'pi-agent') : join(home, '.pi', 'agent');

/** The `sedge` inside the app: Contents/Resources/sedge on macOS, a `sedge` folder beside the executable elsewhere. */
function bundledSedge() {
    const exe = Paths.executable() ?? '';
    if (exe.includes('.app/Contents/MacOS/'))
        return `${exe.split('/Contents/MacOS/')[0]}/Contents/Resources/sedge/sedge`;
    const dir = exe.slice(0, Math.max(exe.lastIndexOf('/'), exe.lastIndexOf('\\')));
    return join(dir, 'sedge', os === 'windows' ? 'sedge.exe' : 'sedge');
}

const sedge =
    BUILD.dev && !BUILD.bundled
        ? {
              command: BUILD.bun,
              // The screenshots' build runs sedge from source as the release it shows.
              prefix:
                  BUILD.screenshots && BUILD.version
                      ? ['--define', `SEDGE_VERSION="${BUILD.version}"`, BUILD.main]
                      : [BUILD.main],
          }
        : { command: bundledSedge(), prefix: [] as string[] };

const paths = appPaths({
    os,
    home,
    appData: BUILD.dev ? BUILD.appData : dataDir(),
    sedgeHome,
    agentDir,
});

export const config = {
    ...paths,
    dev: BUILD.dev,
    /**
     * macOS: the content runs to the top under a hidden title bar, with the traffic lights in the
     * sidebar's top bar. Windows and Linux (and a dev build made with `--plain-chrome`): the
     * system's title bar, and nothing to make room for.
     */
    hiddenTitleBar: os === 'macos' && !(BUILD.dev && BUILD.plainChrome),
    /** A dev build taking the docs' screenshots: it looks like a release (scripts/screenshots.ts). */
    screenshots: BUILD.dev && !!BUILD.screenshots,
    socket: Paths.socket(sedgeHome),
    /** How to run sedge: the program and the arguments before a subcommand. */
    sedge,
    /** What every sedge and pi the app starts gets on top of the app's environment. */
    env: {
        // The app's own sedge: the app updates it with itself, and on macOS it's started so that the
        // app's Dock icon doesn't stay for it (packages/daemon: install method, startDaemon).
        SEDGE_INSTALLED_BY: 'desktop',
        ...(BUILD.dev && {
            SEDGE_HOME: sedgeHome,
            SEDGE_SECRET_STORE: 'file',
            HOME: join(BUILD.sedgeHome, 'home'),
            SEDGE_CODING_AGENT_DIR: agentDir,
            PI_CODING_AGENT_DIR: agentDir,
        }),
    } as Record<string, string>,
};

/** A folder for chats started in `cwd`, as pi names its own (so the app and the terminal share them). */
export const sessionFolder = paths.sessionFolder;

/** Paths in `text` under your home folder, written from ~ (as the terminal writes them). */
export const shortPaths = (text: string) =>
    config.home ? text.split(config.home + config.sep).join(`~${config.sep}`) : text;

/** A path written from ~ back in full. */
export const longPath = (path: string) =>
    config.home && /^~([/\\]|$)/.test(path) ? config.home + path.slice(1) : path;
