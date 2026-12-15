import { reject, reply } from './http';

/**
 * Google issues a Desktop client secret even for PKCE. Only this Worker holds it.
 * There are no cookies, redirects, token storage, request logs or configurable upstreams.
 * Requests from older builds keep their isolated tester and demonstration routes.
 * Shared sign-in uses the production registration for basic access. During review
 * Google manages the audience for the internal Mail test through its test project.
 */
export interface GoogleRegistration {
    readonly GOOGLE_CLIENT_ID: string;
    readonly GOOGLE_CLIENT_SECRET: string;
    readonly GOOGLE_TESTER: string;
    readonly GOOGLE_MAIL_PROJECT?: 'testing' | 'production';
    readonly GOOGLE_REVIEW_CLIENT_ID?: string;
    readonly GOOGLE_REVIEW_CLIENT_SECRET?: string;
    readonly GOOGLE_REVIEWER?: string;
}

const GOOGLE = 'https://oauth2.googleapis.com/token';
const SCOPES = ['openid', 'email'];
const MAIL = 'https://mail.google.com/';
const EMAIL = 'https://www.googleapis.com/auth/userinfo.email';
const MAX_BODY = 8192;

const field = (value: unknown) =>
    typeof value === 'string' && /^[!-~]{1,4096}$/.test(value) ? value : undefined;

/** Copy only supported fields. A caller cannot provide credentials, a scope or an endpoint. */
const grant = (body: string, id: string): URLSearchParams | undefined => {
    const params = new URLSearchParams(body);
    if (params.get('client_id') !== id) return;
    const grant_type = params.get('grant_type');
    if (grant_type === 'refresh_token' && params.size === 3) {
        const refresh_token = field(params.get('refresh_token'));
        if (refresh_token) return new URLSearchParams({ grant_type, refresh_token });
    }
    if (grant_type === 'authorization_code' && params.size === 5) {
        const code = field(params.get('code'));
        const code_verifier = params.get('code_verifier') ?? '';
        const redirect_uri = params.get('redirect_uri') ?? '';
        const port = Number(/^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/$/.exec(redirect_uri)?.[1]);
        if (
            code &&
            /^[A-Za-z0-9._~-]{43,128}$/.test(code_verifier) &&
            port >= 1024 &&
            port <= 65535
        )
            return new URLSearchParams({ grant_type, code, code_verifier, redirect_uri });
    }
    return;
};

/** Only Google's direct TLS response can establish the identity. Legacy routes
 * also check the original tester. Never accept an ID token from the client. */
type Grant = { id: string; secret: string; mail: boolean; tester?: string };
function validIdentity(token: string | undefined, registration: Grant) {
    if (!token) return false;
    const part = token.split('.')[1];
    if (!part) return false;
    try {
        const claims = JSON.parse(atob(part.replaceAll('-', '+').replaceAll('_', '/'))) as Record<
            string,
            unknown
        >;
        return (
            (claims.iss === 'accounts.google.com' ||
                claims.iss === 'https://accounts.google.com') &&
            claims.aud === registration.id &&
            claims.email_verified === true &&
            typeof claims.email === 'string' &&
            claims.email.trim().length > 0 &&
            (!registration.tester ||
                claims.email.toLowerCase() === registration.tester.toLowerCase())
        );
    } catch {
        return false;
    }
}

async function exchange(request: Request, current: Grant, previousMail?: Grant) {
    if (
        request.headers.get('content-type')?.split(';', 1)[0]?.trim() !==
            'application/x-www-form-urlencoded' ||
        request.headers.has('content-encoding')
    )
        return reject(415);
    const size = Number(request.headers.get('content-length'));
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BODY) return reject(413);
    const body = await request.text();
    if (body.length > MAX_BODY) return reject(413);
    // After a project switch, renew an existing Mail grant only with its original client.
    // New authorizations always use the client advertised by discovery.
    const old = previousMail && grant(body, previousMail.id);
    const renewal = old?.get('grant_type') === 'refresh_token';
    const registration = renewal && previousMail ? previousMail : current;
    const form = renewal ? old : grant(body, current.id);
    if (!form) return reject(400);
    form.set('client_id', registration.id);
    form.set('client_secret', registration.secret);
    const upstream = await fetch(GOOGLE, {
        method: 'POST',
        headers: {
            accept: 'application/json',
            'content-type': 'application/x-www-form-urlencoded',
        },
        redirect: 'error',
        body: form,
        signal: AbortSignal.timeout(15_000),
    });
    const result = (await upstream.json()) as Record<string, unknown>;
    if (!upstream.ok || result.error) {
        // A revoked grant needs another sign-in. Other errors must not sign someone out.
        return result.error === 'invalid_grant'
            ? reject(400, 'invalid_grant')
            : reject(502, 'exchange_failed');
    }
    const scopes =
        typeof result.scope === 'string' ? result.scope.split(/\s+/).filter(Boolean) : [];
    if (
        !scopes.includes('openid') ||
        !scopes.some((s) => s === EMAIL || s === 'email') ||
        scopes.includes(MAIL) !== registration.mail ||
        scopes.some((s) => s !== EMAIL && !SCOPES.includes(s) && !(registration.mail && s === MAIL))
    )
        return reject(403, 'invalid_scope');
    const access_token = field(result.access_token);
    const refresh_token = field(result.refresh_token);
    const id_token = field(result.id_token);
    const expires_in = result.expires_in;
    if (
        !access_token ||
        typeof expires_in !== 'number' ||
        !Number.isSafeInteger(expires_in) ||
        expires_in <= 0 ||
        (form.get('grant_type') === 'authorization_code' && (!refresh_token || !id_token)) ||
        (result.refresh_token !== undefined && !refresh_token)
    )
        return reject(502, 'exchange_failed');
    if (!validIdentity(id_token, registration)) return reject(403, 'access_denied');
    return reply({ access_token, refresh_token, expires_in, id_token, scope: scopes.join(' ') });
}

export async function googleRequest(
    endpoint: 'client' | 'token',
    request: Request,
    env: GoogleRegistration,
) {
    const review = request.headers.get('x-sedge-google-review');
    const access = request.headers.get('x-sedge-google-access');
    if (access !== null && access !== 'identity' && access !== 'mail') return reject(400);
    if (review !== null && (access !== null || review !== 'mail' || !env.GOOGLE_REVIEWER))
        return reject(403, 'access_denied');
    if (access === 'mail' && !['testing', 'production'].includes(env.GOOGLE_MAIL_PROJECT ?? ''))
        return reject(503, 'unavailable');

    const mail = review !== null || access === 'mail';
    // The production bindings were originally provisioned for Google's review.
    const production =
        review !== null ||
        access === 'identity' ||
        (access === 'mail' && env.GOOGLE_MAIL_PROJECT === 'production');
    const tester =
        review !== null ? env.GOOGLE_REVIEWER : access === null ? env.GOOGLE_TESTER : undefined;
    if (!access && !tester) return reject(503, 'unavailable');
    if (production && env.GOOGLE_REVIEW_CLIENT_ID === env.GOOGLE_CLIENT_ID)
        return reject(403, 'access_denied');
    const id = production ? env.GOOGLE_REVIEW_CLIENT_ID : env.GOOGLE_CLIENT_ID;
    const secret = production ? env.GOOGLE_REVIEW_CLIENT_SECRET : env.GOOGLE_CLIENT_SECRET;
    if (!id?.endsWith('.apps.googleusercontent.com') || !secret) return reject(503, 'unavailable');
    if (endpoint === 'client')
        return reply({ client_id: id, scopes: mail ? [...SCOPES, MAIL] : SCOPES });
    const previousMail =
        access === 'mail' &&
        production &&
        env.GOOGLE_CLIENT_ID?.endsWith('.apps.googleusercontent.com') &&
        env.GOOGLE_CLIENT_SECRET
            ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET, mail: true }
            : undefined;
    return exchange(request, { id, secret, mail, ...(tester ? { tester } : {}) }, previousMail);
}
