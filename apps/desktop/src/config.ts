// Where sedge and the app's own data live, for this build. `build.gen.ts` (scripts/configure.ts)
// says which build: a release uses your sedge (~/.sedge, its socket and workspace, pi's own agent
// folder for logins and sessions, the `sedge` shipped inside the app); a dev build runs on a
// throwaway sedge home with its own agent folder, and sedge from the repo's source.
import { Paths } from 'sedge-native';
import { BUILD } from './build.gen';

const os = Paths.os();
const sep = os === 'windows' ? '\\' : '/';
const home = Paths.home() ?? '';
const join = (...parts: string[]) => parts.join(sep);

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

const sedge = BUILD.dev
    ? { command: BUILD.bun, prefix: [BUILD.main] }
    : { command: bundledSedge(), prefix: [] as string[] };
const appData = BUILD.dev ? BUILD.appData : (Paths.data() ?? join(home, '.sedge-desktop'));

export const config = {
    dev: BUILD.dev,
    os,
    sep,
    home,
    sedgeHome,
    socket: Paths.socket(sedgeHome),
    workspace: join(sedgeHome, 'workspace'),
    memory: join(sedgeHome, 'memory'),
    configFile: join(sedgeHome, 'config.json'),
    agentDir,
    /** The app's own files: prefs, drafts, titles, file snapshots. */
    appData,
    /** How to run sedge: the program and the arguments before a subcommand. */
    sedge,
    /** What every sedge and pi the app starts gets on top of the app's environment: nothing in a release. */
    env: BUILD.dev
        ? {
              SEDGE_HOME: sedgeHome,
              SEDGE_SECRET_STORE: 'file',
              HOME: join(BUILD.sedgeHome, 'home'),
              SEDGE_CODING_AGENT_DIR: agentDir,
              PI_CODING_AGENT_DIR: agentDir,
          }
        : ({} as Record<string, string>),
    /** DEV: the app's own channel for approvals, until the daemon has approval requests. */
    channel: BUILD.dev ? BUILD.channel : null,
    invite: BUILD.dev ? BUILD.invite : null,
};

/** A folder for chats started in `cwd`, as pi names its own (so the app and the terminal share them). */
export const sessionFolder = (cwd: string) =>
    join(agentDir, 'sessions', `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`);
