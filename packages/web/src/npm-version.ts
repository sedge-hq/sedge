import { defineSignal, field, type Kit, type Settings } from '@sedge-hq/kit';

const settings = {
    package: field.text(
        'Public npm package name or npmjs.com package link. The public registry receives this name.',
    ),
    tag: field.optional(
        field.text(
            'Release tag to follow. Defaults to latest. For preview builds, try beta or next.',
        ),
    ),
};

export function packageName(value: string) {
    const input = value.trim();
    const link = URL.canParse(input) ? new URL(input) : undefined;
    const name = link
        ? (['https://www.npmjs.com', 'https://npmjs.com'].includes(link.origin) &&
              !link.username &&
              !link.password &&
              link.pathname.match(/^\/package\/((?:@[^/]+\/)?[^/]+)(?:\/v\/[^/]+)?\/?$/)?.[1]) ||
          ''
        : input;
    if (
        name.length > 214 ||
        !/^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i.test(name)
    )
        throw new Error(
            'Enter a public package name like @sedge-hq/kit or paste its npmjs.com link.',
        );
    return name;
}
function target(s: Settings<typeof settings>) {
    const name = packageName(s.package);
    const tag = s.tag?.trim() || 'latest';
    if (!/^[a-z][a-z\d._-]{0,63}$/i.test(tag))
        throw new Error('Use a release tag like latest or beta.');
    return { name, tag };
}
type Get = (url: string, init: RequestInit) => Promise<Response>;
export async function* version(s: Settings<typeof settings>, kit: Kit, get: Get = fetch) {
    const { name, tag } = target(s);
    const url = 'https://registry.npmjs.org/' + encodeURIComponent(name) + '/' + tag;
    let previous = await kit.memo.get('version');
    while (!kit.signal.aborted) {
        const response = await get(url, {
            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(15_000)]),
            redirect: 'error',
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(
                'The npm registry returned ' +
                    response.status +
                    '. Check the public package name and release tag.',
            );
        }
        const data = (await response.json()) as { name?: string; version?: string };
        if (data?.name !== name || !data.version || typeof data.version !== 'string')
            throw new Error('The registry didn’t return this package’s version.');
        const current = data.version;
        if (previous !== current) {
            if (previous !== undefined) {
                const page =
                    'https://www.npmjs.com/package/' + name + '/v/' + encodeURIComponent(current);
                yield {
                    text:
                        name +
                        ' (' +
                        tag +
                        ') changed from ' +
                        previous +
                        ' to ' +
                        current +
                        '. ' +
                        page,
                    details: { package: name, tag, previous, version: current, url: page },
                };
            }
            if (kit.signal.aborted) return;
            await kit.memo.set('version', current);
            previous = current;
        }
        kit.status('Watching ' + name + ' · ' + tag + ' is ' + current);
        await kit.sleep(30 * 60_000);
    }
}

export default defineSignal({
    name: 'npm-version',
    summary: 'a new version on a public npm package’s release tag like latest or beta',
    settings,
    validate: target,
    watch: version,
});
