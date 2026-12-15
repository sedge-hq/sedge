export function reply(body: Record<string, unknown>, status = 200) {
    return Response.json(body, {
        status,
        headers: {
            'cache-control': 'no-store',
            'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
            'referrer-policy': 'no-referrer',
            'strict-transport-security': 'max-age=31536000',
            'x-content-type-options': 'nosniff',
        },
    });
}

export const reject = (status: number, error = 'invalid_request') => reply({ error }, status);
