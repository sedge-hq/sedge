export default {
    async fetch(request) {
        if (request.url !== 'https://oauth2.googleapis.com/token')
            return Response.json({ error: 'wrong_destination' }, { status: 400 });
        const form = new URLSearchParams(await request.text());
        const token = form.get('refresh_token');
        const registration = token === 'basic' ? 'production' : 'example';
        if (
            form.get('client_id') !== registration + '.apps.googleusercontent.com' ||
            form.get('client_secret') !== registration + '-client-secret'
        )
            return Response.json({ error: 'invalid_client' }, { status: 400 });
        if (token === 'basic' || token === 'mail') {
            const claims = {
                iss: 'https://accounts.google.com',
                aud: form.get('client_id'),
                email: 'another@example.invalid',
                email_verified: true,
            };
            return Response.json({
                expires_in: 3600,
                access_token: 'renewed-' + token,
                id_token: 'id.' + btoa(JSON.stringify(claims)) + '.test',
                scope: token === 'mail' ? 'openid email https://mail.google.com/' : 'openid email',
            });
        }
        if (token === 'redirect') return Response.redirect('https://example.invalid/', 307);
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
    },
};
