export default {
    async fetch(request) {
        if (request.url !== 'https://oauth2.googleapis.com/token')
            return Response.json({ error: 'wrong_destination' }, { status: 400 });
        const form = new URLSearchParams(await request.text());
        if (form.get('client_secret') !== 'example-client-secret')
            return Response.json({ error: 'invalid_client' }, { status: 400 });
        if (form.get('refresh_token') === 'redirect')
            return Response.redirect('https://example.invalid/', 307);
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
    },
};
