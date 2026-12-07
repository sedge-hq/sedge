// Windows: starting a program in the background with a console that has no window (CREATE_NO_WINDOW),
// which neither Bun nor Node can ask for. The daemon starts this way: detached, it would have no
// console, and every console program it runs (the browser's agent-browser, a bash command, an MCP
// server, llama-server) would open a console window of its own, flashing up and closing. With a
// windowless console of its own, everything it starts shares that one, unseen; and it isn't a
// terminal's, so closing the terminal `sedge start` ran in leaves it running.
import { dlopen, FFIType, ptr } from 'bun:ffi';

/**
 * One command line from an argv, as Windows programs split it again (CommandLineToArgvW): a part
 * with a space, a tab or a quote is quoted, its quotes escaped, and backslashes before a quote (or
 * the closing one) doubled.
 */
export function windowsCommandLine(argv: ReadonlyArray<string>): string {
    return argv
        .map((arg) => {
            if (arg !== '' && !/[\s"]/.test(arg)) return arg;
            let out = '"';
            let slashes = 0;
            for (const char of arg) {
                if (char === '\\') {
                    slashes++;
                    continue;
                }
                if (char === '"') out += '\\'.repeat(slashes * 2 + 1) + '"';
                else out += '\\'.repeat(slashes) + char;
                slashes = 0;
            }
            return `${out}${'\\'.repeat(slashes * 2)}"`;
        })
        .join(' ');
}

/**
 * An environment block for CreateProcessW: `NAME=value` each, sorted by name without regard to case
 * (as Windows wants it), each ended by a NUL and the whole by another. Unset values are left out.
 */
export function windowsEnvironment(env: Record<string, string | undefined>): string {
    const pairs = Object.entries(env).filter(
        (pair): pair is [string, string] => pair[1] !== undefined && pair[0] !== '',
    );
    pairs.sort(([a], [b]) => {
        const [x, y] = [a.toUpperCase(), b.toUpperCase()];
        return x < y ? -1 : x > y ? 1 : 0;
    });
    return `${pairs.map(([name, value]) => `${name}=${value}\0`).join('')}\0`;
}

const wide = (text: string) => Buffer.from(`${text}\0`, 'utf16le');

const GENERIC_READ = 0x8000_0000;
const FILE_APPEND_DATA = 0x0004;
const SHARE_ALL = 0x0000_0007; // read, write and delete: the log can be read and rotated meanwhile
const OPEN_EXISTING = 3;
const OPEN_ALWAYS = 4;
const FILE_ATTRIBUTE_NORMAL = 0x80;
const INVALID_HANDLE = 0xffff_ffff_ffff_ffffn;
const STARTF_USESTDHANDLES = 0x100;
const CREATE_NEW_PROCESS_GROUP = 0x0000_0200;
const CREATE_UNICODE_ENVIRONMENT = 0x0000_0400;
const EXTENDED_STARTUPINFO_PRESENT = 0x0008_0000;
const CREATE_NO_WINDOW = 0x0800_0000;
const PROC_THREAD_ATTRIBUTE_HANDLE_LIST = 0x0002_0002n;

/** kernel32's calls this needs (BOOL is a 32-bit int, a HANDLE 64 bits), opened on first use. */
let opened: ReturnType<typeof openKernel32> | undefined;
const openKernel32 = () => {
    const { ptr: p, i32, u32, u64 } = FFIType;
    return dlopen('kernel32.dll', {
        CreateFileW: { args: [p, u32, u32, p, u32, u32, u64], returns: u64 },
        CloseHandle: { args: [u64], returns: i32 },
        GetLastError: { args: [], returns: u32 },
        InitializeProcThreadAttributeList: { args: [p, u32, u32, p], returns: i32 },
        // SIZE_T is 64 bits on 64-bit Windows.
        UpdateProcThreadAttribute: { args: [p, u32, u64, p, u64, u64, u64], returns: i32 },
        DeleteProcThreadAttributeList: { args: [p], returns: FFIType.void },
        CreateProcessW: { args: [u64, p, u64, u64, i32, u32, p, p, p, p], returns: i32 },
    }).symbols;
};

/**
 * CreateProcessW's ten arguments, named and typed: bun:ffi takes any number of anything, and one
 * too many shifts the rest along (Windows then sees no STARTUPINFO, and says error 87).
 */
type CreateProcess = (
    applicationName: bigint,
    commandLine: Uint8Array,
    processAttributes: bigint,
    threadAttributes: bigint,
    inheritHandles: number,
    creationFlags: number,
    environment: Uint8Array,
    currentDirectory: Uint8Array | null,
    startupInfo: Uint8Array,
    processInformation: Uint8Array,
) => number;

/** Bytes for a structure, and a view to fill them in by offset (little-endian, as Windows is). */
const struct = (size: number) => {
    const bytes = new Uint8Array(size);
    return { bytes, view: new DataView(bytes.buffer) };
};

/**
 * Starts `argv` in the background, its output appended to `log`, with a console of its own that has
 * no window and nothing of this process's but what it's given: the log, and NUL for its input (a
 * pipe this process got from whoever started it, the desktop app waiting for `sedge start` to end,
 * stays this process's, so that one isn't kept waiting). The started program's id.
 */
export function spawnWithoutWindow(
    argv: ReadonlyArray<string>,
    options: { log: string; env: Record<string, string | undefined>; cwd?: string },
): number {
    const k = (opened ??= openKernel32());
    const fail = (what: string) => new Error(`${what} failed (Windows error ${k.GetLastError()})`);

    // SECURITY_ATTRIBUTES { nLength, lpSecurityDescriptor, bInheritHandle: TRUE }: handles its
    // child may be given.
    const inheritable = struct(24);
    inheritable.view.setUint32(0, 24, true);
    inheritable.view.setUint32(16, 1, true);
    const open = (path: string, access: number, disposition: number) => {
        const handle = k.CreateFileW(
            wide(path),
            access,
            SHARE_ALL,
            inheritable.bytes,
            disposition,
            FILE_ATTRIBUTE_NORMAL,
            0n,
        );
        if (handle === INVALID_HANDLE || handle === 0n) throw fail(`opening ${path}`);
        return handle;
    };
    const output = open(options.log, FILE_APPEND_DATA, OPEN_ALWAYS);
    let input = 0n;
    let list: Buffer | undefined;
    try {
        input = open('NUL', GENERIC_READ, OPEN_EXISTING);

        // Only these two handles are inherited (PROC_THREAD_ATTRIBUTE_HANDLE_LIST).
        const handles = struct(16);
        handles.view.setBigUint64(0, input, true);
        handles.view.setBigUint64(8, output, true);
        const size = new BigUint64Array(1);
        k.InitializeProcThreadAttributeList(null, 1, 0, size);
        list = Buffer.alloc(Number(size[0]));
        if (!k.InitializeProcThreadAttributeList(list, 1, 0, size))
            throw fail('InitializeProcThreadAttributeList');
        if (
            !k.UpdateProcThreadAttribute(
                list,
                0,
                PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                handles.bytes,
                16n,
                0n,
                0n,
            )
        )
            throw fail('UpdateProcThreadAttribute');

        // STARTUPINFOEXW: STARTUPINFOW (104 bytes on 64-bit Windows) and the attribute list.
        const startup = struct(112);
        startup.view.setUint32(0, 112, true); // cb
        startup.view.setUint32(60, STARTF_USESTDHANDLES, true); // dwFlags
        startup.view.setBigUint64(80, input, true); // hStdInput
        startup.view.setBigUint64(88, output, true); // hStdOutput
        startup.view.setBigUint64(96, output, true); // hStdError
        startup.view.setBigUint64(104, BigInt(ptr(list)), true); // lpAttributeList

        // PROCESS_INFORMATION { hProcess, hThread, dwProcessId, dwThreadId }.
        const started = struct(24);
        const createProcess: CreateProcess = (...args) => k.CreateProcessW(...args);
        const ok = createProcess(
            0n,
            // CreateProcessW may write into the command line: a buffer of its own.
            wide(windowsCommandLine(argv)),
            0n,
            0n,
            1, // bInheritHandles: only those in the list
            CREATE_NO_WINDOW |
                CREATE_NEW_PROCESS_GROUP |
                CREATE_UNICODE_ENVIRONMENT |
                EXTENDED_STARTUPINFO_PRESENT,
            Buffer.from(windowsEnvironment(options.env), 'utf16le'),
            options.cwd ? wide(options.cwd) : null,
            startup.bytes,
            started.bytes,
        );
        if (!ok) throw fail(`starting ${argv[0]}`);
        k.CloseHandle(started.view.getBigUint64(0, true));
        k.CloseHandle(started.view.getBigUint64(8, true));
        return started.view.getUint32(16, true);
    } finally {
        if (list) k.DeleteProcThreadAttributeList(list);
        if (input) k.CloseHandle(input);
        k.CloseHandle(output);
    }
}
