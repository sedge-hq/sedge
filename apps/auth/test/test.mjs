import worker from './worker.js';

const env = {
    LIMIT: { limit: async () => ({ success: true }) },
    GOOGLE_CLIENT_ID: 'example.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'example-client-secret',
    GOOGLE_TESTER: 'example@example.invalid',
    GOOGLE_MAIL_PROJECT: 'testing',
    GOOGLE_REVIEW_CLIENT_ID: 'production.apps.googleusercontent.com',
    GOOGLE_REVIEW_CLIENT_SECRET: 'production-client-secret',
};

export default {
    async test() {
        for (const [token, expected, access] of [
            ['expired', 400],
            ['redirect', 503],
            ['basic', 200, 'identity'],
            ['mail', 200, 'mail'],
        ]) {
            const body = new URLSearchParams({
                client_id:
                    access === 'identity' ? env.GOOGLE_REVIEW_CLIENT_ID : env.GOOGLE_CLIENT_ID,
                grant_type: 'refresh_token',
                refresh_token: token,
            }).toString();
            const request = new Request('https://auth.sedge.sh/v1/google/token', {
                method: 'POST',
                headers: {
                    'content-type': 'application/x-www-form-urlencoded',
                    'content-length': String(body.length),
                    'cf-connecting-ip': '192.0.2.1',
                    'x-sedge-exchange': '1',
                    ...(access ? { 'x-sedge-google-access': access } : {}),
                },
                body,
            });
            const response = await worker.fetch(request, env);
            if (
                response.status !== expected ||
                (access && (await response.json()).access_token !== 'renewed-' + token) ||
                (token === 'expired' && (await response.json()).error !== 'invalid_grant')
            )
                throw new Error(
                    `${token} grant returned HTTP ${response.status} instead of ${expected}`,
                );
        }
    },
};
