import { account, defineSignal, field, secret } from '@sedge-hq/kit';
import { github as provider, SCOPES } from '@sedge-hq/oauth';
import { github } from './api';

interface Release {
    readonly id: number;
    readonly tag_name: string;
    readonly name: string | null;
    readonly html_url: string;
    readonly draft: boolean;
    readonly prerelease: boolean;
    readonly published_at: string | null;
}

function repository(repo: string) {
    const name = repo
        .trim()
        .replace(/^https:\/\/github\.com\//i, '')
        .replace(/(?:\/releases)?\/?$/, '');
    if (!/^[\w-]+\/[\w.-]+$/.test(name) || /\/\.{1,2}$/.test(name))
        throw new Error('Enter the project as owner/name, like sedge-hq/sedge.');
    return name;
}

export default defineSignal({
    name: 'github-release',
    summary: 'new releases of an app or library on GitHub, with optional previews',
    settings: {
        repo: field.text(
            'Project name or GitHub link, like sedge-hq/sedge. Public projects need no account.',
        ),
        previews: field.optional(field.flag('Include prereleases, such as beta versions.')),
        account: field.optional(
            account('For private projects only. This grants access to private repositories.', [
                provider([SCOPES.githubRepo]),
            ]),
        ),
        api: field.optional(
            field.text('GitHub Enterprise API address. Leave empty for github.com.'),
        ),
        token: field.optional(
            secret('Instead of an account, a token that can read the project’s contents.'),
        ),
    },
    validate({ repo }) {
        repository(repo);
    },
    async *watch({ repo, previews, account, token, api }, kit) {
        const name = repository(repo);
        if (account && token) throw new Error('Choose a GitHub account or a token.');
        const request = github(kit, { account, token }, api, true);
        let saved = await kit.memo.get('releases');
        while (!kit.signal.aborted) {
            const found = await request<Release[]>('/repos/' + name + '/releases?per_page=100');
            const visible = found.filter(
                (r) => !r.draft && r.published_at && (previews || !r.prerelease),
            );
            const ids = visible.map((r) => r.id);
            if (saved) {
                const last = new Set<number>(JSON.parse(saved));
                for (const r of visible.reverse()) {
                    if (last.has(r.id)) continue;
                    yield {
                        text:
                            name +
                            ' released ' +
                            (r.name || r.tag_name) +
                            (r.prerelease ? ' (preview)' : '') +
                            ' ' +
                            r.html_url,
                        key: String(r.id),
                        details: {
                            repo: name,
                            tag: r.tag_name,
                            title: r.name ?? r.tag_name,
                            preview: r.prerelease,
                            published: r.published_at,
                            url: r.html_url,
                        },
                    };
                }
            }
            const current = JSON.stringify(ids);
            if (current !== saved && !kit.signal.aborted) await kit.memo.set('releases', current);
            saved = current;
            kit.status('Watching releases of ' + name);
            await kit.sleep('10 minutes');
        }
    },
});
