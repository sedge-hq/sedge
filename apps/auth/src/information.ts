// This page never receives request data or bindings. Keep even the favicon local.
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 180">
<path fill="#3fb950" d="M0 0h16v72h16v36h32V36H48V0h16v36h16v72h16V72h32V0h16v72h-16v36h-16v36H96v36H32v-36H16v-36H0z"/></svg>`;

export interface ServiceInfo {
    name: string;
    summary: string;
    access: string;
    exchange: string;
}

type Listing = ServiceInfo & { id: string };

const escape = (text: string) =>
    text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');

function directory(services: ReadonlyArray<Listing>) {
    return `
    <h1>Sign in from Sedge</h1>
    <p>Open <strong>Connectors → Accounts</strong> in the desktop app and choose a service.
    You’ll sign in on that provider’s website. This site will never ask for your password.</p>
    <nav aria-label="Hosted providers">
        <h2>Providers that use this service</h2>
        <ul>${services
            .map(
                (service) => `
            <li><a href="/${escape(service.id)}">
                <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 6 0 0 1 15 0"/></svg>
                <span><strong>${escape(service.name)}</strong><br>${escape(service.summary)}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>
            </a></li>`,
            )
            .join('')}
        </ul>
    </nav>
    <section>
        <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 1 1 10 0v3m-5 5v2"/></svg>
        <h2>What passes through this service?</h2>
        <p>When you sign in or renew access, Sedge exchanges codes and tokens with your provider
        through this service. It returns the tokens to your device without saving them here.
        Select a provider above to see what you share.</p>
    </section>`;
}

function details(provider: Listing) {
    const name = escape(provider.name);
    return `
    <h1>Connect ${name} in Sedge</h1>
    <p>Open <strong>Connectors → Accounts</strong> in the desktop app and choose <strong>${name}</strong>.
    Review the permissions before you sign in on the provider’s website.</p>
    <section>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.5 8.5 8 11 4.5-2.5 8-6 8-11V5z"/><path d="m8.5 11.5 2.4 2.4 4.8-5"/></svg>
        <h2>What Sedge can access</h2>
        <p>${escape(provider.access)}</p>
    </section>
    <section>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h16l-4-4m4 14H4l4 4M20 7l-4 4M4 17l4-4"/></svg>
        <h2>What happens to your sign-in</h2>
        <p>${escape(provider.exchange)}</p>
    </section>`;
}

const page = (services: ReadonlyArray<Listing>, selected?: Listing) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${selected ? escape(selected.name) + ' sign-in' : 'Account connections'} · Sedge</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(mark)}">
<style>
:root {
    color-scheme: light dark;
    --bg: #fff; --ink: #1f2328; --body: #46515e; --line: #d1d9e0;
    --green: #1a7f37; --wash: #ecf9ee; --dots: #d8e7db;
}
@media (prefers-color-scheme: dark) {
    :root {
        --bg: #0d1117; --ink: #e6edf3; --body: #abb5c1; --line: #30363d;
        --green: #56d364; --wash: #142b1c; --dots: #243e2c;
    }
}
body {
    margin: 0; display: grid; place-items: center; min-height: 100vh; min-height: 100svh;
    color: var(--ink); background: var(--bg); font: 1rem/1.6 system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
}
body::before {
    content: ""; position: absolute; inset: 0 0 auto; height: min(20vh, 10rem); pointer-events: none;
    background: radial-gradient(var(--dots) 1px, transparent 1.25px) center top / 16px 16px;
    mask-image: linear-gradient(black, transparent);
}
main { position: relative; width: min(35rem, 100% - 3rem); padding: 3rem 0; }
header, footer, .brand { display: flex; align-items: center; }
header, footer { justify-content: space-between; gap: .75rem; flex-wrap: wrap; }
a { color: var(--green); text-underline-offset: .22em; text-decoration-thickness: 1px; }
a:hover { text-decoration-thickness: 2px; }
a:focus-visible { outline: 2px solid var(--green); outline-offset: .3rem; border-radius: 2px; }
.brand { gap: .6rem; font-size: 1.4rem; font-weight: 720; letter-spacing: -.05em; color: var(--ink); text-decoration: none; }
.brand svg { width: 1.15rem; }
.brand path { fill: var(--green); }
header a:not(.brand) { font-size: .9rem; }
nav { margin-top: 1.8rem; }
ul { margin: .65rem 0 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: .85rem; }
li + li { border-top: 1px solid var(--line); }
nav a { padding: .9rem 1rem; display: grid; grid-template-columns: 1.4rem 1fr 1rem; align-items: center; gap: 1rem; text-decoration: none; color: var(--body); font-size: .9rem; }
li:first-child a { border-radius: .8rem .8rem 0 0; }
li:last-child a { border-bottom-left-radius: .8rem; border-bottom-right-radius: .8rem; }
nav a:hover, nav a:focus-visible { background: var(--wash); }
nav strong { font-size: 1rem; }
h1 { margin: 2.25rem 0 .8rem; font-size: clamp(1.9rem, 6vw, 2.6rem); letter-spacing: -.046em; line-height: 1.14; text-wrap: balance; }
p { color: var(--body); margin: 0; text-wrap: pretty; }
strong { color: var(--ink); font-weight: 600; }
section { display: grid; grid-template-columns: 1.4rem 1fr; gap: .25rem 1rem; margin-top: 1.75rem; }
nav svg, section svg { stroke: var(--green); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; fill: none; width: 100%; }
section svg { margin-top: .18rem; }
h2 { font-size: 1rem; margin: 0; font-weight: 640; letter-spacing: -.015em; }
section p { grid-column: 2; font-size: .95rem; }
footer { border-top: 1px solid var(--line); margin-top: 2.25rem; padding-top: 1.15rem; font-size: .9rem; }
</style>
</head>
<body>
<main>
    <header>
        <a class="brand" href="https://sedge.sh/">${mark}sedge</a>
        ${selected ? '<a href="/">← All providers</a>' : ''}
    </header>
    ${selected ? details(selected) : directory(services)}
    <footer>
        <a href="https://sedge.sh/docs/accounts">Connecting accounts</a>
        <a href="mailto:hello@thebinary.dev">Contact support</a>
    </footer>
</main>
</body>
</html>`;

export function informationPages(services: ReadonlyArray<Listing>) {
    const pages = new Map<string, (method: 'GET' | 'HEAD') => Response>();
    pages.set('/', information(page(services)));
    for (const service of services)
        pages.set(`/${service.id}`, information(page(services, service)));
    return pages;
}

function information(html: string) {
    return (method: 'GET' | 'HEAD') =>
        new Response(method === 'HEAD' ? null : html, {
            headers: {
                'content-type': 'text/html; charset=utf-8',
                // Keep the zone's optional analytics script off this page.
                'cache-control': 'no-store, no-transform',
                'referrer-policy': 'no-referrer',
                'strict-transport-security': 'max-age=31536000',
                'x-content-type-options': 'nosniff',
                'content-security-policy':
                    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
            },
        });
}
