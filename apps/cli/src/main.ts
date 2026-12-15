#!/usr/bin/env bun
import { sedgePaths, VERSION } from '@sedge-hq/core';

/*
 * The entry point stays tiny and imports only what the command needs: pi alone takes about a
 * second to load, so `sedge stop` shouldn't pay for it, and `sedge` shouldn't load the daemon.
 *
 *   sedge [pi flags] [message]   the TUI (pi's interactive mode, Sedge's extension)
 *   sedge -p "…"                 print mode
 *   sedge start|stop|update      the daemon
 *   sedge doctor                 checks the setup
 *   sedge emit|events            hand a signal an event; watch what became of its events
 *   sedge completions <shell>    a tab-completion script
 *   sedge manual [query]         the docs, searched (and the man page, with --roff)
 *   sedge install|uninstall      packages of channels and signals
 *   sedge pi …                   pi's own commands
 */
/** Bold in a terminal; plain when piped or with NO_COLOR. No colour library for one weight. */
const bold = (text: string) =>
    process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[1m${text}\x1b[22m` : text;

const HELP = `sedge ${VERSION}: an always-on agent that lives on your machine

${bold('Usage')}
  sedge [options] [message]     open the TUI (starts the daemon if it isn't running)
  sedge -p "<prompt>"           print one reply and exit
  sedge dash [tab] [agent]      the dashboard: agents, inbox, runs, outbox, timers, memory, logs
  sedge start [--service]       run the daemon; --service also starts it at login
  sedge stop                    stop the daemon and remove the login service
  sedge update [--check]        update sedge
  sedge doctor                  check the setup: config, daemon, channels, signals, models
  sedge emit <signal> <text>    hand a signal an event, from a script (--details '<json>')
  sedge events <signal> [-f]    a signal's latest events and what became of each; -f follows
  sedge connectors [words]      find channels and signals by task or service, offline
  sedge install <package>       add channels and signals, e.g. sedge install telegram
  sedge uninstall <package>     remove a package you installed
  sedge uninstall               remove sedge from this machine (--keep-data keeps ~/.sedge)
  sedge pi <command>            pi's commands: install, remove, list, config, mcp, update --extensions
  sedge completions <shell>     print tab completion for bash, zsh, fish or powershell
  sedge manual [query]          look something up in sedge's manual (also: man sedge)
  sedge secret <name>           print an MCP server's secret from the keychain, for mcp.json

Each command has its own help: sedge <command> --help.

${bold('In the TUI')}
Type /sedge setup to choose a model and permissions, or /sedge starters for ideas.
Ask for what you want ("set up telegram", "tell me when my CI fails"): sedge sets it up, and
asks you for secrets in a hidden field.

The TUI and -p also take --model, --continue, --resume, --thinking and the rest of the agent's
options; see them with: sedge pi --help`;

/** pi subcommands that only exist under `sedge pi`. */
const PI_COMMANDS = new Set(['remove', 'list', 'config', 'mcp', 'auth']);

const args = process.argv.slice(2);
const [first = ''] = args;
const paths = sedgePaths();

// After an update, bring the tab-completion scripts and the man page up to date (once; not while
// writing them).
if (
    first !== 'completions' &&
    first !== '--completions' &&
    first !== 'manual' &&
    first !== 'read-pdf' &&
    first !== 'package-manager'
) {
    const { refreshCompletions } = await import('./completions');
    try {
        refreshCompletions(paths);
    } catch {
        // Completion is a nicety: never in the way of the command.
    }
}

if (first === '--version' || first === '-v') {
    console.log(`sedge ${VERSION}`);
} else if (first === '--help' || first === '-h' || first === 'help') {
    console.log(HELP);
} else if (first === 'completions' || first === '--completions') {
    // The parser writes completion scripts; `sedge completions zsh` is its `--completions zsh`.
    process.argv = [...process.argv.slice(0, 2), '--completions', ...args.slice(1)];
    const { runSedgeCommand } = await import('./commands');
    runSedgeCommand();
} else if (first === 'read-pdf') {
    const { runReadPdf } = await import('./read-pdf');
    await runReadPdf(args.slice(1));
} else if (first === 'secret') {
    // mcp.json runs this for an MCP server's key (add_mcp_server): MCP secrets only, nothing else.
    const { readMcpSecret } = await import('@sedge-hq/daemon/mcp-config');
    const prefixAt = args.indexOf('--prefix');
    const prefix = prefixAt > 0 ? (args[prefixAt + 1] ?? '') : '';
    try {
        process.stdout.write(`${prefix}${await readMcpSecret(paths, args[1] ?? '')}`);
    } catch (error) {
        console.error(`sedge: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    }
} else if (first === 'package-manager') {
    const { runPackageManager } = await import('./package-manager');
    process.exitCode = await runPackageManager(args.slice(1));
} else if (first === 'manual') {
    const { runManual } = await import('./manual-command');
    runManual(args.slice(1));
} else if (first === 'dash' && !args.includes('--help') && !args.includes('-h')) {
    const { runDash } = await import('./dash');
    runDash(paths, args.slice(1));
} else if (
    [
        'start',
        'stop',
        'update',
        'install',
        'uninstall',
        'connectors',
        'doctor',
        'dash',
        'emit',
        'events',
    ].includes(first)
) {
    const { runSedgeCommand } = await import('./commands');
    runSedgeCommand();
} else if (first === 'pi') {
    const { runPiCli } = await import('./pi');
    await runPiCli(args.slice(1));
} else if (PI_COMMANDS.has(first)) {
    console.error(`sedge: '${first}' is a pi command; run it as: sedge pi ${args.join(' ')}`);
    process.exitCode = 1;
} else {
    const { runSedgeTui } = await import('./pi');
    await runSedgeTui(paths, args);
}
