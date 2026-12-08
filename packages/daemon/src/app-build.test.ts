import { sedgePaths } from '@sedge-hq/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp, filesProblems, readAppFiles, saveAppFiles } from './app-build';

const home = async () => sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-app-build-')));

const APP = `import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Page, PageHeader, Stat, StatGrid } from '@/components/sedge';
import { useRecords } from '@/sedge';
import { Total } from '@app/parts/total';

export default function App() {
    const rows = useRecords<{ amount: number }>();
    return (
        <Page>
            <PageHeader title="Spending" />
            <StatGrid><Stat label="Entries" value={rows.length} /></StatGrid>
            <Card><CardHeader><CardTitle>Total</CardTitle></CardHeader><CardContent className="text-emerald-600"><Total rows={rows} /></CardContent></Card>
        </Page>
    );
}
`;
const TOTAL = `export const Total = ({ rows }: { rows: { amount: number }[] }) => <b>{rows.reduce((n, r) => n + r.amount, 0)}</b>;\n`;

describe('an app made of files', () => {
    it(
        'builds into a page that mounts it, with the classes it uses compiled',
        { timeout: 120_000 },
        async () => {
            const built = await buildApp(await home(), {
                'app.tsx': APP,
                'parts/total.tsx': TOTAL,
            });
            if (!built.ok) throw new Error(built.errors.join('\n'));
            expect(built.html).toContain('<div id="root"></div>');
            expect(built.html).toContain('<script type="module">');
            // Tailwind saw the app's own files: a class only the app uses is in the CSS.
            expect(built.html).toMatch(/\.text-emerald-600\s*\{/);
            // Nothing in it can end the script early.
            const script = built.html.slice(built.html.indexOf('<script type="module">') + 22);
            expect(script.indexOf('</script>')).toBe(script.length - '</script></body>'.length);
        },
    );

    it("says where it doesn't build, in the app's own paths", { timeout: 120_000 }, async () => {
        const built = await buildApp(await home(), {
            'app.tsx': `import { Nothing } from '@app/missing';\nexport default function App() { return <div>{Nothing}</div>; }\n`,
        });
        expect(built.ok).toBe(false);
        if (built.ok) return;
        expect(built.errors.join('\n')).toMatch(/missing/);
        const broken = await buildApp(await home(), {
            'app.tsx': `export default function App() { return <div>; }\n`,
        });
        expect(broken.ok).toBe(false);
        if (!broken.ok) expect(broken.errors.join('\n')).toContain('src/app.tsx:1:');
    });

    it("keeps a look of its own: its CSS comes after sedge's", { timeout: 120_000 }, async () => {
        const built = await buildApp(await home(), {
            'app.tsx': `import '@app/theme.css';\nexport default function App() { return <div className="bg-primary">hi</div>; }\n`,
            'theme.css': ':root { --primary: #ff5a1f; }\n',
        });
        if (!built.ok) throw new Error(built.errors.join('\n'));
        const css = built.html.slice(0, built.html.indexOf('</style>'));
        expect(css.lastIndexOf('#ff5a1f')).toBeGreaterThan(css.indexOf('--primary'));
    });

    it('refuses files an app can’t have, and needs app.tsx', () => {
        expect(filesProblems({ 'page.tsx': '' })).toEqual([expect.stringContaining('app.tsx')]);
        expect(filesProblems({ 'app.tsx': '', '../../etc/passwd.ts': '' }).join(' ')).toContain(
            '../../etc/passwd.ts',
        );
        expect(filesProblems({ 'app.tsx': '', '/abs.ts': '' }).length).toBe(1);
        expect(filesProblems({ 'app.tsx': '', 'run.sh': '' }).length).toBe(1);
        expect(filesProblems({ 'app.tsx': 'x'.repeat(1024 * 1024 + 1) })).toEqual([
            'Its files are over 1 MB together.',
        ]);
    });

    it('keeps its files, and saving again replaces them all', async () => {
        const paths = await home();
        await saveAppFiles(paths, 'spend', { 'app.tsx': APP, 'parts/total.tsx': TOTAL });
        expect(await readAppFiles(paths, 'spend')).toEqual({
            'app.tsx': APP,
            'parts/total.tsx': TOTAL,
        });
        await saveAppFiles(paths, 'spend', { 'app.tsx': APP });
        expect(await readAppFiles(paths, 'spend')).toEqual({ 'app.tsx': APP });
        expect(await readAppFiles(paths, 'other')).toBeUndefined();
    });
});
