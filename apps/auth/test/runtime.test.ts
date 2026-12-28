import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// A browser-like fetch in Bun accepts options that the deployed version of workerd may
// reject before a single request goes out. Use the release flags and Mail project.
// globalOutbound is a second in-process Worker. No requests can reach the internet.
it('can exchange a grant in the deployed Workers runtime without following redirects', async () => {
    const root = join(import.meta.dirname, '..');
    const config = Bun.JSONC.parse(await Bun.file(join(root, 'wrangler.jsonc')).text()) as {
        compatibility_date: string;
        compatibility_flags?: string[];
        vars: { GOOGLE_MAIL_PROJECT: string };
    };
    const dir = await mkdtemp(join(tmpdir(), 'sedge-exchange-'));
    try {
        const build = await Bun.build({
            entrypoints: [join(root, 'src/worker.ts')],
            target: 'browser',
        });
        expect(build.success).toBe(true);
        await Bun.write(join(dir, 'worker.js'), build.outputs[0]!);
        for (const name of ['test.mjs', 'provider.mjs'])
            await Bun.write(join(dir, name), Bun.file(join(import.meta.dirname, name)));
        await Bun.write(
            join(dir, 'test.capnp'),
            `
            using Workerd = import "/workerd/workerd.capnp";
            const suite :Workerd.Config = (services = [
                (name = "test", worker = (
                    modules = [
                        (name = "test.mjs", esModule = embed "test.mjs"),
                        (name = "worker.js", esModule = embed "worker.js")
                    ],
                    compatibilityDate = "${config.compatibility_date}",
                    compatibilityFlags = ${JSON.stringify(config.compatibility_flags ?? [])},
                    bindings = [(name = "GOOGLE_MAIL_PROJECT", text = ${JSON.stringify(config.vars.GOOGLE_MAIL_PROJECT)})],
                    globalOutbound = "provider"
                )),
                (name = "provider", worker = (
                    modules = [(name = "provider.mjs", esModule = embed "provider.mjs")],
                    compatibilityDate = "${config.compatibility_date}"
                ))
            ]);
        `,
        );
        const result = Bun.spawnSync(['workerd', 'test', 'test.capnp'], {
            cwd: dir,
            timeout: 15_000,
        });
        expect(result.exitCode, result.stderr.toString()).toBe(0);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}, 20_000);
