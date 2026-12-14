import { readdir, readFile, statfs } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';

const GB = 1024 ** 3;

/** What this computer can run models with. */
export interface Machine {
    /** "Apple M3 Pro", "NVIDIA GeForce RTX 4090", or the processor's name. */
    readonly name: string;
    /** All of its memory. */
    readonly memory: number;
    /** What a model can use at full speed: the graphics card's memory, or its share of the Mac's. */
    readonly fast: number;
    /** Whether there's a graphics chip to run on; without one, everything is slow. */
    readonly graphics: boolean;
    /** MLX discovery is available on Apple silicon. */
    readonly mlx?: boolean;
    /** How fast the memory a model sits in is read, in bytes a second: that's what sets its speed. */
    readonly bandwidth: number;
}

/**
 * How a model will run here: `good` with room to spare, `tight` when little else fits beside it,
 * `slow` when it has to use the processor or spill out of the graphics card, `no` when it won't.
 */
export type Fit = 'good' | 'tight' | 'slow' | 'no';

/**
 * The share of a Mac's memory macOS lets the graphics chip use: two thirds, three quarters from
 * 36 GB up.
 */
export const appleShare = (memory: number) => memory * (memory >= 36 * GB ? 3 / 4 : 2 / 3);

/**
 * A Mac's memory speed in GB a second, by its chip (Apple's numbers; the smaller of two where a chip
 * comes in two). Newer ones than these are at least as fast as the last.
 */
const APPLE: Record<string, ReadonlyArray<number>> = {
    '': [68, 100, 100, 120, 153],
    Pro: [200, 200, 150, 273, 307],
    Max: [400, 400, 300, 410, 460],
    Ultra: [800, 800, 800, 800, 800],
};
export const appleBandwidth = (chip: string) => {
    const [, generation = '1', kind = ''] = /M(\d+)(?: (Pro|Max|Ultra))?/.exec(chip) ?? [];
    const speeds = APPLE[kind]!;
    return speeds[Math.min(Number(generation), speeds.length) - 1]! * 1e9;
};

/**
 * Tokens a second, about: each one reads all the weights it uses, and no computer gets the full
 * speed of its memory. `used` is the share a token uses, for models made of experts.
 */
export const speedOf = (weights: number, used: number, machine: Machine) =>
    (machine.bandwidth * 0.6) / Math.max(1, weights * used);

/** Slower than this is slower than reading, and an agent writes a lot nobody reads. */
const SLOW = 8;

/** What a model takes while it runs: its weights, its context, and what the server needs. */
export const needs = (size: number) => size * 1.1 + 2 * GB;

export const fitOf = (size: number, machine: Machine, used = 1): Fit => {
    const need = needs(size);
    if (need <= machine.fast && speedOf(size, used, machine) < SLOW) return 'slow';
    if (machine.graphics && need <= machine.fast * 0.8) return 'good';
    if (machine.graphics && need <= machine.fast) return 'tight';
    return need <= machine.memory * 0.75 ? 'slow' : 'no';
};

/** `nvidia-smi`'s cards: the name of the first, and the memory of them all. */
export const parseNvidia = (output: string) => {
    const cards = output
        .trim()
        .split('\n')
        .map((line) => line.split(',').map((part) => part.trim()))
        .filter((parts) => Number(parts[1]) > 0);
    if (cards.length === 0) return undefined;
    return {
        name: cards[0]![0]!,
        memory: cards.reduce((sum, card) => sum + Number(card[1]) * 1024 ** 2, 0),
    };
};

const nvidia = async () => {
    const smi = Bun.which('nvidia-smi');
    if (!smi) return undefined;
    const proc = Bun.spawn(
        [smi, '--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
        { stdout: 'pipe', stderr: 'ignore', timeout: 5_000 },
    );
    const output = await new Response(proc.stdout).text();
    return (await proc.exited) === 0 ? parseNvidia(output) : undefined;
};

/** Where Windows keeps each graphics adapter's name and memory (the usual query stops at 4 GB). */
const WINDOWS_ADAPTERS =
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';

/** What `reg query` says of the adapters: the one with the most memory of its own. */
export const parseWindowsCards = (output: string) => {
    const cards: Array<{ name: string; memory: number }> = [];
    let name = '';
    for (const line of output.split(/\r?\n/)) {
        if (line.startsWith('HKEY')) name = '';
        const described = /^\s+DriverDesc\s+REG_SZ\s+(.+)$/.exec(line);
        if (described) name = described[1]!.trim();
        const size = /^\s+HardwareInformation\.qwMemorySize\s+REG_QWORD\s+(0x[0-9a-f]+)/i.exec(
            line,
        );
        if (size) cards.push({ name, memory: Number(size[1]) });
    }
    return cards.toSorted((a, b) => b.memory - a.memory)[0];
};

const windowsCard = async () => {
    const proc = Bun.spawn(['reg', 'query', WINDOWS_ADAPTERS, '/s'], {
        stdout: 'pipe',
        stderr: 'ignore',
        timeout: 5_000,
    });
    // It also says it may not read some keys, and ends with an error for that.
    return parseWindowsCards(await new Response(proc.stdout).text());
};

/** AMD's driver on Linux says how much memory its card has. */
const linuxCard = async () => {
    for (const card of await readdir('/sys/class/drm')) {
        const memory = Number(
            await readFile(`/sys/class/drm/${card}/device/mem_info_vram_total`, 'utf8').catch(
                () => 0,
            ),
        );
        if (memory > 0) return { name: 'AMD graphics card', memory };
    }
    return undefined;
};

/** Less than this is a chip that borrows the computer's own memory: no faster than the processor. */
const OWN_MEMORY = 3.5 * GB;

export const readMachine = async (): Promise<Machine> => {
    const memory = totalmem();
    const cpu = cpus()[0]?.model.trim() ?? 'This computer';
    if (process.platform === 'darwin' && process.arch === 'arm64')
        return {
            name: cpu,
            memory,
            fast: appleShare(memory),
            graphics: true,
            mlx: true,
            bandwidth: appleBandwidth(cpu),
        };
    const found =
        (await nvidia().catch(() => undefined)) ??
        (await (
            process.platform === 'win32'
                ? windowsCard()
                : process.platform === 'linux'
                  ? linuxCard()
                  : Promise.resolve(undefined)
        ).catch(() => undefined));
    const card = found && found.memory >= OWN_MEMORY ? found : undefined;
    return card
        ? // Cards differ, but all of them are much faster than the processor's memory.
          { name: card.name, memory, fast: card.memory, graphics: true, bandwidth: 400e9 }
        : { name: cpu, memory, fast: 0, graphics: false, bandwidth: 50e9 };
};

/** Bytes free where the models are kept. */
export const freeSpace = async (dir: string) => {
    const disk = await statfs(dir);
    return disk.bavail * disk.bsize;
};

/** The most context worth giving a model here: agents need a lot, and each step doubles its cost. */
export const contextFor = (size: number, most: number, machine: Machine) => {
    const room = (machine.graphics ? machine.fast : machine.memory * 0.75) - needs(size);
    const wanted = room > 12 * GB ? 131_072 : room > 4 * GB ? 65_536 : 32_768;
    return Math.min(wanted, most || wanted);
};
