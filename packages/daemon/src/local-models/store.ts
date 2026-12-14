import {
    type LocalModel,
    type LocalModels,
    localModelsDir,
    localModelsFile,
    readLocalModels,
} from '@sedge-hq/core';
import { roomForModel } from '@sedge-hq/protocol';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { type Choice, fileUrl, type Hit, makeCatalogue } from './catalogue';
import { fetchFile, partOf, sizeOf } from './download';
import {
    installServer,
    type LlamaServer,
    preset,
    serverSize,
    startServer,
    tryModel,
} from './llama';
import { contextFor, freeSpace, type Machine, readMachine } from './machine';

/** What was asked for, written down so a restart can go on with it. */
interface Plan {
    readonly model: LocalModel;
    readonly files: ReadonlyArray<{ path: string; size: number; sha256: string }>;
}

export interface Download {
    readonly id: string;
    readonly repo: string;
    readonly quant: string;
    readonly name: string;
    /** `checking`: it's here, and being tried once. `paused` also after a restart. */
    readonly state: 'downloading' | 'checking' | 'paused' | 'failed';
    readonly received: number;
    readonly total: number;
    /** Why it stopped, when it failed. */
    readonly problem?: string | undefined;
}

interface Running {
    plan: Plan;
    state: Download['state'];
    received: number;
    total: number;
    problem?: string;
    stop: AbortController;
    done: Promise<void>;
}

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Once nothing arrived for this long, the connection is given up and tried again. */
const STALLED = 45_000;
const TRIES = 6;

/** Keep operations ordered even if a previous one failed. */
const sequence = () => {
    let tail: Promise<unknown> = Promise.resolve();
    return <A>(work: () => Promise<A>): Promise<A> => {
        const done = tail.then(work, work);
        tail = done.catch(() => undefined);
        return done;
    };
};

const writeWhole = async (file: string, text: string) => {
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(8).toString('hex')}.new`;
    try {
        await writeFile(tmp, text, { mode: 0o600, flag: 'wx' });
        await rename(tmp, file);
    } catch (error) {
        await rm(tmp, { force: true }).catch(() => undefined);
        throw error;
    }
};

/**
 * The models on this computer: downloads them, checks that each runs, keeps the list that everyone
 * offers them from, and keeps the server that runs them going while there are any.
 */
export const makeLocalModels = (options: {
    readonly home: string;
    /** Where the server writes its log. */
    readonly log: string;
    readonly report: (message: string) => void;
    readonly machine?: () => Promise<Machine>;
}) => {
    const { home, log, report } = options;
    const dir = localModelsDir(home);
    const plansFile = join(dir, 'downloads.json');
    const downloads = new Map<string, Running>();
    const readMachineOnce = options.machine ?? readMachine;
    let known: Promise<Machine> | undefined;
    const machine = () => (known ??= readMachineOnce());
    const catalogue = makeCatalogue(machine);

    let local: LocalModels = readLocalModels(home) ?? {
        port: 0,
        key: randomBytes(24).toString('hex'),
        models: [],
    };
    // Cancels, starts and completed downloads all update the same files. Unique temporary
    // names alone wouldn't keep an older list from replacing a newer one.
    const write = sequence();
    const saveModels = (next: Partial<LocalModels>) =>
        write(async () => {
            const updated = { ...local, ...next };
            await writeWhole(localModelsFile(home), `${JSON.stringify(updated, null, 4)}\n`);
            local = updated;
        });
    const savePlans = () =>
        write(() =>
            writeWhole(
                plansFile,
                `${JSON.stringify(
                    [...downloads.values()].map((each) => each.plan),
                    null,
                    4,
                )}\n`,
            ),
        );

    // Commands for one model can arrive from several windows or the terminal. Share
    // repeated clicks and finish cleanup before starting another transfer of that model.
    type Change = 'download' | 'pause' | 'resume' | 'remove';
    const pending = new Map<string, { action: Change; done: Promise<void> }>();
    const change = (id: string, action: Change, work: () => Promise<void>) => {
        const last = pending.get(id);
        if (last?.action === action) return last.done;
        const done = (last?.done ?? restored).then(work, work).finally(() => {
            if (pending.get(id)?.done === done) pending.delete(id);
        });
        pending.set(id, { action, done });
        return done;
    };
    let restored = Promise.resolve();

    const at = (path: string) => {
        const file = resolve(dir, path);
        if (!file.startsWith(`${dir}${sep}`)) throw new Error(`${path} isn't a file of a model.`);
        return file;
    };

    // ── The server ─────────────────────────────────────────────────────────────────────────────
    let server: LlamaServer | undefined;
    let closing = false;
    // One change at a time: starting, telling it about models and stopping would trip each other.
    const inTurn = sequence();
    const installingServer = sequence();
    const watch = (running: LlamaServer) =>
        void running.exited.then(async (code) => {
            if (server !== running) return;
            server = undefined;
            if (closing || local.models.length === 0) return;
            report(`The model server stopped (${code}); starting it again`);
            await Bun.sleep(5_000);
            if (!closing)
                await inTurn(() => serve(local.models)).catch((error) =>
                    report(`The model server didn't start: ${words(error)}`),
                );
        });
    /** Has the server run exactly these models, starting or stopping it as needed. */
    const serve = async (models: ReadonlyArray<LocalModel>) => {
        if (models.length === 0) {
            const old = server;
            server = undefined;
            await old?.stop();
            return undefined;
        }
        if (server) {
            await writeFile(join(dir, 'presets.ini'), preset(home, models));
            await server.reload();
            return server;
        }
        const started = await startServer({
            home,
            port: local.port || undefined,
            key: local.key,
            models,
            log,
        });
        server = started;
        watch(started);
        if (started.port !== local.port) await saveModels({ port: started.port });
        return started;
    };

    // ── Downloads ──────────────────────────────────────────────────────────────────────────────
    const fetchAll = async (entry: Running) => {
        const { plan, stop } = entry;
        // The server comes with the first model; what it adds is in the total.
        const extra = serverSize(home);
        entry.total = plan.model.size + extra;
        await mkdir(dir, { recursive: true });
        const missing = await Promise.all(
            plan.files.map(
                async (file) =>
                    file.size - (await sizeOf(partOf(at(`${plan.model.repo}/${file.path}`)))),
            ),
        );
        const need = missing.reduce((sum, bytes) => sum + bytes, extra);
        const free = await freeSpace(dir);
        if (!roomForModel(free, need))
            throw new Error(
                `There isn't room for it: it needs ${gigabytes(need)} and ${gigabytes(free)} is free.`,
            );
        let before = 0;
        const step = async (
            size: number,
            run: (signal: AbortSignal, onBytes: (have: number) => void) => Promise<void>,
        ) => {
            for (let tries = 1; ; tries++) {
                stop.signal.throwIfAborted();
                const stalled = new AbortController();
                let timer = setTimeout(() => stalled.abort(), STALLED);
                const start = entry.received;
                try {
                    await run(AbortSignal.any([stop.signal, stalled.signal]), (have) => {
                        clearTimeout(timer);
                        timer = setTimeout(() => stalled.abort(), STALLED);
                        entry.received = before + have;
                    });
                    break;
                } catch (error) {
                    stop.signal.throwIfAborted();
                    // It goes on from where it was, so only tries that got nowhere count.
                    if (entry.received > start) tries = 1;
                    if (tries >= TRIES) throw error;
                    await delay(1_000 * 2 ** tries, undefined, { signal: stop.signal });
                } finally {
                    clearTimeout(timer);
                }
            }
            before += size;
            entry.received = before;
        };
        if (extra > 0)
            await installingServer(() =>
                step(extra, (signal, onBytes) => installServer(home, signal, onBytes)),
            );
        for (const file of plan.files)
            await step(file.size, (signal, onBytes) =>
                fetchFile(
                    {
                        url: fileUrl(plan.model.repo, file.path),
                        to: at(`${plan.model.repo}/${file.path}`),
                        size: file.size,
                        sha256: file.sha256,
                    },
                    signal,
                    onBytes,
                ),
            );
    };
    /** Tries it once, so a model that can't run here says so now and not in the middle of a chat. */
    const check = async (entry: Running) => {
        entry.stop.signal.throwIfAborted();
        entry.state = 'checking';
        const { model } = entry.plan;
        const running = await serve([...local.models.filter((m) => m.id !== model.id), model]);
        try {
            const speed = await tryModel(
                running!,
                local.key,
                model.id,
                AbortSignal.any([entry.stop.signal, AbortSignal.timeout(300_000)]),
            );
            entry.stop.signal.throwIfAborted();
            await saveModels({
                models: [
                    ...local.models.filter((m) => m.id !== model.id),
                    { ...model, ...(speed ? { speed } : {}) },
                ],
            });
        } catch (error) {
            await serve(local.models).catch(() => undefined);
            entry.stop.signal.throwIfAborted();
            throw new Error(`It's downloaded, but it doesn't run here: ${words(error)}`);
        }
    };
    const run = (plan: Plan) => {
        const entry: Running = {
            plan,
            state: 'downloading',
            received: 0,
            total: plan.model.size,
            stop: new AbortController(),
            done: Promise.resolve(),
        };
        downloads.set(plan.model.id, entry);
        entry.done = (async () => {
            try {
                await savePlans();
                entry.stop.signal.throwIfAborted();
                await fetchAll(entry);
                await inTurn(() => check(entry));
                downloads.delete(plan.model.id);
                await savePlans();
            } catch (error) {
                if (entry.stop.signal.aborted) entry.state = 'paused';
                else {
                    entry.state = 'failed';
                    entry.problem = words(error);
                    report(`${plan.model.name}: ${words(error)}`);
                }
            }
        })();
        return entry;
    };

    const planOf = async (hit: Hit, choice: Choice): Promise<Plan> => ({
        model: {
            id: modelId(hit.repo, choice.quant),
            name: hit.name,
            repo: hit.repo,
            quant: choice.quant,
            files: choice.files.map((file) => `${hit.repo}/${file.path}`),
            vision: hit.vision[0] && `${hit.repo}/${hit.vision[0].path}`,
            size: choice.size,
            context: contextFor(choice.size, hit.context, await machine()),
            tools: hit.tools,
            thinking: hit.thinking,
        },
        files: [...choice.files, ...hit.vision],
    });

    const deleteFiles = async (model: LocalModel) => {
        const kept = new Set(
            local.models
                .filter((other) => other.id !== model.id)
                .flatMap((other) => [...other.files, other.vision]),
        );
        for (const { plan } of downloads.values()) {
            for (const path of plan.model.files) kept.add(path);
            if (plan.model.vision) kept.add(plan.model.vision);
        }
        for (const file of [...model.files, model.vision]) {
            if (!file || kept.has(file)) continue;
            await rm(at(file), { force: true });
            await rm(partOf(at(file)), { force: true });
            // The folders it was in, once nothing else is in them.
            for (let folder = dirname(at(file)); folder !== dir; folder = dirname(folder))
                if (
                    !(await rmdir(folder).then(
                        () => true,
                        () => false,
                    ))
                )
                    break;
        }
    };

    const restore = async () => {
        const plans = await readFile(plansFile, 'utf8').then(
            (text) => JSON.parse(text) as ReadonlyArray<Plan>,
            () => [],
        );
        for (const plan of plans) {
            const here = await Promise.all(
                plan.files.map(async (file) => {
                    const path = at(`${plan.model.repo}/${file.path}`);
                    return (await sizeOf(path)) || (await sizeOf(partOf(path)));
                }),
            );
            downloads.set(plan.model.id, {
                plan,
                state: 'paused',
                received: here.reduce((sum, bytes) => sum + bytes, 0),
                total: plan.model.size,
                stop: new AbortController(),
                done: Promise.resolve(),
            });
        }
    };

    return {
        /** Takes up where the last daemon left off: the server, and what it was downloading. */
        start: async () => {
            restored = restore();
            await restored;
            // Deleted by hand: not offered any more.
            const there = local.models.filter((model) =>
                model.files.every((f) => existsSync(at(f))),
            );
            if (there.length !== local.models.length) await saveModels({ models: there });
            if (there.length > 0) await inTurn(() => serve(local.models));
        },
        /** Stops the server and any download, which go on from here next time. */
        close: async () => {
            closing = true;
            for (const entry of downloads.values()) entry.stop.abort();
            await Promise.allSettled([...pending.values()].map(({ done }) => done));
            for (const entry of downloads.values()) entry.stop.abort();
            await Promise.all([...downloads.values()].map((entry) => entry.done));
            await inTurn(async () => {
                const old = server;
                server = undefined;
                await old?.stop();
            });
        },
        status: async () => {
            await restored;
            return {
                machine: await machine(),
                free: await mkdir(dir, { recursive: true }).then(() => freeSpace(dir)),
                extra: serverSize(home),
                models: local.models,
                downloads: [...downloads.values()].map(
                    ({ plan, state, received, total, problem }): Download => ({
                        id: plan.model.id,
                        repo: plan.model.repo,
                        quant: plan.model.quant,
                        name: plan.model.name,
                        state,
                        received,
                        total,
                        ...(problem ? { problem } : {}),
                    }),
                ),
            };
        },
        browse: catalogue.browse,
        search: (query: string) => (query.trim() ? catalogue.search(query) : catalogue.suggested()),
        /** Starts a download, or goes on with one that stopped. Answers once it's under way. */
        download: async (repo: string, quant: string) => {
            const id = modelId(repo, quant);
            await change(id, 'download', async () => {
                const old = downloads.get(id);
                if (old?.state === 'downloading' || old?.state === 'checking') return;
                if (old) {
                    run(old.plan);
                    return;
                }
                if (local.models.some((model) => model.id === id)) return;
                const hit = await catalogue.one(repo);
                const choice = hit?.choices.find((each) => each.quant === quant);
                if (!hit || !choice) throw new Error(`${repo} has no ${quant} to download.`);
                run(await planOf(hit, choice));
            });
            return id;
        },
        resume: (id: string) =>
            change(id, 'resume', async () => {
                const entry = downloads.get(id);
                if (!entry) throw new Error(`Nothing called ${id} is being downloaded.`);
                if (entry.state === 'paused' || entry.state === 'failed') run(entry.plan);
            }),
        pause: (id: string) =>
            change(id, 'pause', async () => {
                const entry = downloads.get(id);
                if (!entry) throw new Error(`Nothing called ${id} is being downloaded.`);
                entry.stop.abort();
                await entry.done;
            }),
        /** Deletes a model, or what there is of one, from the disk. */
        remove: (id: string) =>
            change(id, 'remove', async () => {
                const entry = downloads.get(id);
                if (entry) {
                    entry.stop.abort();
                    await entry.done;
                    downloads.delete(id);
                    try {
                        await savePlans();
                    } catch (error) {
                        if (!local.models.some((each) => each.id === id)) downloads.set(id, entry);
                        throw error;
                    }
                }
                const model = local.models.find((each) => each.id === id) ?? entry?.plan.model;
                if (!model) throw new Error(`There is no model called ${id} here.`);
                if (local.models.some((each) => each.id === id)) {
                    await inTurn(async () => {
                        await saveModels({ models: local.models.filter((each) => each.id !== id) });
                        await serve(local.models).catch((error) => report(words(error)));
                    });
                }
                await deleteFiles(model);
            }),
    };
};

export type LocalModelsStore = ReturnType<typeof makeLocalModels>;

/** "unsloth/Qwen3.5-9B-GGUF" at Q4_K_M is `Qwen3.5-9B-Q4_K_M`. */
export const modelId = (repo: string, quant: string) =>
    `${repo
        .split('/')
        .pop()!
        .replace(/[-_.]?GGUF$/i, '')}-${quant}`;

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
