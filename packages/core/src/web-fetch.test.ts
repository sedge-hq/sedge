import { afterAll, describe, expect, test } from 'vitest';
import { fetchPage } from './web-fetch';

// A site that has its docs as Markdown for agents, and as HTML for browsers.
const server = Bun.serve({
    port: 0,
    fetch(request) {
        const markdownFirst = (request.headers.get('accept') ?? '').startsWith('text/markdown');
        if (new URL(request.url).pathname === '/html-only')
            return new Response(
                '<html><head><title>Only HTML</title></head><body><main><h1>Hi</h1><p>A page.</p></main></body></html>',
                {
                    headers: { 'content-type': 'text/html; charset=utf-8' },
                },
            );
        return markdownFirst
            ? new Response('# Install\n\nRun `bun add sedge`.\n', {
                  headers: { 'content-type': 'text/markdown; charset=utf-8' },
              })
            : new Response(
                  '<html><body><nav>menu</nav><main><h1>Install</h1></main></body></html>',
                  {
                      headers: { 'content-type': 'text/html' },
                  },
              );
    },
});
afterAll(() => server.stop(true));
const at = (path: string) => `http://127.0.0.1:${server.port}${path}`;

describe('web fetch', () => {
    test('a site with Markdown for agents sends it, as it wrote it', async () => {
        const page = await fetchPage(at('/docs'));
        expect(page.type).toBe('text/markdown');
        expect(page.title).toBe('Install');
        expect(page.text).toBe('# Install\n\nRun `bun add sedge`.\n');
    });

    test('a site with only HTML still comes back as Markdown', async () => {
        const page = await fetchPage(at('/html-only'));
        expect(page.type).toBe('text/html');
        expect(page.title).toBe('Only HTML');
        expect(page.text).toContain('# Hi');
        expect(page.text).toContain('A page.');
    });
});
