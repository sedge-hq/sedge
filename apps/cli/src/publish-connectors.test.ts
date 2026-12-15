import { expect, it } from 'vitest';
import { publishConnectors } from '../../../scripts/publish-connectors';

it('does not ship a broken catalog and lists all independent package failures in one run', async () => {
    const packages: Array<{
        name: string;
        version: string;
        dependencies?: Record<string, string>;
    }> = [
        { name: 'kit', version: '1' },
        { name: 'oauth', version: '2', dependencies: { kit: '1' } },
        { name: 'mail', version: '3', dependencies: { oauth: '2' } },
        { name: 'web', version: '4', dependencies: { kit: '1', other: '3' } },
        { name: 'calendar', version: '4', dependencies: { kit: '1' } },
    ];
    const attempted: string[] = [];
    await expect(
        publishConnectors(packages, async (p) => {
            attempted.push(p.name);
            if (p.name === 'web' || p.name === 'oauth') throw new Error('not authorized');
        }),
    ).rejects.toThrow(/oauth@2[^\n]*\nmail needs oauth\nweb@4/);
    expect(attempted).toEqual(['kit', 'oauth', 'web', 'calendar']);
});
