type Package = {
    name: string;
    version: string;
    dependencies?: Record<string, string>;
};

/**
 * Publish the kit and the connectors before advertising them in the app. Report independent
 * failures together so the maintainer can finish all missing trusted publishers in one visit.
 * An already-published dependency is ready, too.
 */
export async function publishConnectors<T extends Package>(
    packages: readonly T[],
    publish: (item: T) => Promise<void>,
) {
    const ready = new Set<string>();
    const names = new Set(packages.map((p) => p.name));
    const problems: string[] = [];
    for (const item of packages) {
        const blocked = Object.keys(item.dependencies ?? {}).filter(
            (name) => names.has(name) && !ready.has(name),
        );
        if (blocked.length) {
            problems.push(item.name + ' needs ' + blocked.join(', '));
            continue;
        }
        try {
            await publish(item);
            ready.add(item.name);
        } catch (err) {
            problems.push(item.name + '@' + item.version + ' — ' + String(err));
        }
    }
    if (problems.length)
        throw new Error(
            'Connector publishing incomplete. Rerun after fixing these packages.\n' +
                problems.join('\n'),
        );
}
