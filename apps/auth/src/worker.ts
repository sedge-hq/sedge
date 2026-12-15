import { googleRequest, type GoogleRegistration } from './google';
import { reject } from './http';
import { informationPages, type ServiceInfo } from './information';

interface Env extends GoogleRegistration {
    readonly LIMIT: RateLimit;
}
const HOST = 'https://auth.sedge.sh';

type Service = {
    info: ServiceInfo;
    handle: (endpoint: 'client' | 'token', request: Request, env: Env) => Promise<Response>;
};

// The directory and API have one allowlist. A provider owns its validation, fixed upstream
// and grant policy. The request can only select an existing handler by its exact ID.
const services = new Map<string, Service>([
    [
        'google',
        {
            info: {
                name: 'Google',
                summary: 'Identity and email address · By invitation',
                access: 'Shared Google sign-in is available by invitation. It confirms your identity and email address without giving Sedge access to your Gmail messages. A separate review flow is limited to a designated account. It requests full Gmail access to demonstrate mail features. Its tokens can read, send and permanently delete email.',
                exchange:
                    'To sign you in and keep you connected, this service exchanges a code or refresh token with Google. It checks your email address and returns the tokens to your device without saving them here.',
            },
            handle: googleRequest,
        },
    ],
]);
const pages = informationPages([...services].map(([id, service]) => ({ id, ...service.info })));

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        try {
            const url = new URL(request.url);
            if (url.origin !== HOST || url.search || url.hash) return reject(400);
            const page = pages.get(url.pathname);
            if (page && (request.method === 'GET' || request.method === 'HEAD'))
                return page(request.method);
            if (
                request.headers.get('x-sedge-exchange') !== '1' ||
                ['authorization', 'cookie', 'origin', 'sec-fetch-site'].some((key) =>
                    request.headers.has(key),
                )
            )
                return reject(400);
            const ip = request.headers.get('cf-connecting-ip');
            if (!ip || !(await env.LIMIT.limit({ key: ip })).success)
                return reject(429, 'slow_down');
            const route = /^\/v1\/([a-z0-9-]+)\/(client|token)$/.exec(url.pathname);
            const provider = route?.[1] && services.get(route[1]);
            const endpoint = route?.[2];
            if (
                provider &&
                ((endpoint === 'client' && request.method === 'GET') ||
                    (endpoint === 'token' && request.method === 'POST'))
            )
                return await provider.handle(endpoint, request, env);
            return reject(404);
        } catch {
            // Never reflect upstream errors, URLs, input, exceptions or credentials.
            return reject(503, 'unavailable');
        }
    },
} satisfies ExportedHandler<Env>;
