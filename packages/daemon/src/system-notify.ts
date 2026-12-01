import { Context, Effect, Layer, Queue } from 'effect';

/** What an OS notification shows. */
export interface Popup {
    readonly title: string;
    readonly body: string;
}

/** A program to run, as an argument array (never a shell line), and what to add to its environment. */
export interface NotifyCommand {
    readonly argv: ReadonlyArray<string>;
    readonly env?: Readonly<Record<string, string>>;
}

/** Runs a command to its end, or kills it after `timeout` ms; says how it went. */
export type Spawn = (
    command: NotifyCommand,
    timeout: number,
) => Promise<{ readonly ok: boolean; readonly error?: string }>;

const TITLE_MAX = 64;
const BODY_MAX = 240;
const TIMEOUT = 5_000;

/**
 * Text fit for a notification: control characters (escape sequences included) become spaces, runs
 * of whitespace one space, and anything past `max` characters is cut with an ellipsis, between
 * whole characters.
 */
export const clip = (text: string, max: number) => {
    let flat = '';
    for (const char of text) {
        const code = char.codePointAt(0)!;
        flat += code < 0x20 || (code >= 0x7f && code < 0xa0) ? ' ' : char;
    }
    const chars = Array.from(flat.replace(/\s+/g, ' ').trim());
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

/** notify-send reads the body as markup on most desktops: `<`, `>` and `&` show as themselves. */
const escapeMarkup = (text: string) =>
    text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * The title and body reach the script as arguments (`argv`), never inside its source, so no text
 * can end a string and run something of its own.
 */
const APPLESCRIPT = [
    'on run argv',
    'display notification (item 2 of argv) with title (item 1 of argv)',
    'end run',
];

/** Windows PowerShell's AppUserModelID, which Windows lets show toasts without an installer. */
const POWERSHELL_APP_ID =
    '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';

/** A toast through Windows.UI.Notifications; the text comes from the environment, not the script. */
const TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $xml.GetElementsByTagName('text')
$texts.Item(0).AppendChild($xml.CreateTextNode($env:SEDGE_NOTICE_TITLE)) | Out-Null
$texts.Item(1).AppendChild($xml.CreateTextNode($env:SEDGE_NOTICE_BODY)) | Out-Null
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${POWERSHELL_APP_ID}').Show($toast)
`;

/**
 * The command that shows `popup` on this platform, or `undefined` where there's none: macOS's
 * osascript, `notify-send` on Linux when it's installed, a PowerShell toast on Windows. `which`
 * finds a program on PATH.
 */
export const notifyCommand = (
    platform: NodeJS.Platform,
    which: (program: string) => string | null,
    popup: Popup,
): NotifyCommand | undefined => {
    const title = clip(popup.title, TITLE_MAX) || 'sedge';
    const body = clip(popup.body, BODY_MAX);
    if (platform === 'darwin') {
        // `--` ends osascript's options, so a title starting with `-` is still a title.
        return {
            argv: [
                '/usr/bin/osascript',
                ...APPLESCRIPT.flatMap((line) => ['-e', line]),
                '--',
                title,
                body,
            ],
        };
    }
    if (platform === 'linux') {
        const program = which('notify-send');
        return program
            ? { argv: [program, '--app-name=sedge', '--', title, escapeMarkup(body)] }
            : undefined;
    }
    if (platform === 'win32') {
        const program = which('powershell.exe') ?? which('powershell');
        if (!program) return undefined;
        return {
            argv: [
                program,
                '-NoProfile',
                '-NonInteractive',
                '-ExecutionPolicy',
                'Bypass',
                '-EncodedCommand',
                Buffer.from(TOAST, 'utf16le').toString('base64'),
            ],
            env: { SEDGE_NOTICE_TITLE: title, SEDGE_NOTICE_BODY: body },
        };
    }
    return undefined;
};

/** Bun's spawn: the program itself, no shell, its output dropped, killed past the timeout. */
export const bunSpawn: Spawn = async (command, timeout) => {
    try {
        const proc = Bun.spawn([...command.argv], {
            stdin: 'ignore',
            stdout: 'ignore',
            stderr: 'pipe',
            env: { ...process.env, ...command.env },
            timeout,
        });
        const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
        if (code === 0) return { ok: true };
        return {
            ok: false,
            error: proc.signalCode
                ? `timed out after ${timeout / 1000}s`
                : stderr.trim().slice(0, 200) || `exit ${code}`,
        };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
};

/**
 * The daemon's own OS notifications. `show` never waits for the notification: it is queued (the
 * oldest dropped past a few) and shown one at a time in the background, each killed after 5 s. A
 * failure is logged once, until one works again.
 */
export class SystemNotifier extends Context.Service<
    SystemNotifier,
    {
        /** Whether this system has a way to show one. */
        readonly available: boolean;
        readonly show: (popup: Popup) => Effect.Effect<void>;
    }
>()('sedge/daemon/SystemNotifier') {
    static readonly make = (
        command: (popup: Popup) => NotifyCommand | undefined,
        available: boolean,
        spawn: Spawn,
    ) =>
        Effect.gen(function* () {
            const queue = yield* Queue.sliding<Popup>(8);
            let failing = false;
            yield* Effect.forkScoped(
                Effect.forever(
                    Effect.gen(function* () {
                        const popup = yield* Queue.take(queue);
                        const built = command(popup);
                        if (!built) return;
                        const result = yield* Effect.promise(() => spawn(built, TIMEOUT));
                        if (result.ok) failing = false;
                        else if (!failing) {
                            failing = true;
                            yield* Effect.logWarning(
                                `Couldn't show a notification with ${built.argv[0]}: ${result.error ?? 'it failed'}. Later failures aren't logged until one works.`,
                            );
                        }
                    }),
                ),
            );
            return SystemNotifier.of({
                available,
                show: (popup) =>
                    available ? Queue.offer(queue, popup).pipe(Effect.asVoid) : Effect.void,
            });
        });

    /** This platform's notifier. */
    static readonly layer = Layer.effect(
        SystemNotifier,
        Effect.suspend(() => {
            const which = (program: string) => Bun.which(program);
            const probe = notifyCommand(process.platform, which, { title: '', body: '' });
            return SystemNotifier.make(
                (popup) => notifyCommand(process.platform, which, popup),
                probe !== undefined,
                bunSpawn,
            );
        }),
    );
}
