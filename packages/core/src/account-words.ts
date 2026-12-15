/** What a scope lets sedge do, as a short point ("Read, send and permanently delete Gmail messages"). */
export function scopePoint(scope: string): string {
    const known: Array<[RegExp, string]> = [
        [/^(openid|email|user:email)$|userinfo\.email$/, 'See your email address'],
        [/^profile$|userinfo\.profile$|^read:user$/, 'Read your profile'],
        [/^offline_access$/, 'Stay signed in'],
        [/^https:\/\/mail\.google\.com\/?$/, 'Read, send and permanently delete Gmail messages'],
        [/gmail\.readonly$/, 'Read Gmail'],
        [/gmail\.modify$/, 'Read, change and send Gmail'],
        [/gmail\.send$/, 'Send Gmail messages'],
        [/calendar\.readonly$/, 'See your calendars'],
        [/calendar(\.events)?$/, 'See and change your calendars'],
        [/drive\.readonly$/, 'See your Drive files'],
        [/IMAP\.AccessAsUser\.All$/, 'Read and organise Outlook mail'],
        [/SMTP\.Send$/, 'Send mail as you'],
        [/Calendars\.ReadWrite/, 'See and change your Outlook calendars'],
        [/Calendars\.Read/, 'See your Outlook calendars'],
        [/^notifications$/, 'Read your GitHub notifications'],
        [/^repo$/, 'Read and change public and private repositories'],
        [/^chat:write/, 'Post messages'],
        [/^files:read$/, 'Read shared files'],
        [/^files:write$/, 'Upload files'],
        [/^im:history$/, 'Read direct messages'],
        [/history$/, 'Read messages'],
    ];
    return known.find(([re]) => re.test(scope))?.[1] ?? scope.replace(/^https?:\/\/[^/]+\//, '');
}

/** Read sign-in requirements in the same terms on desktop and in chat. */
export function permissionPoints(scopes: readonly string[], provider?: string): string {
    if (provider === 'github' && !scopes.length)
        return 'See your GitHub username and public profile · Stay signed in';
    const email = 'See your email address';
    const points = [...new Set(scopes.map(scopePoint))].filter((p) => p !== 'Stay signed in');
    return [
        ...(points.includes(email) ? [email] : []),
        ...points.filter((p) => p !== email),
        'Stay signed in',
    ].join(' · ');
}

export const GMAIL_SCOPE = 'https://mail.google.com/';

/** Offer the same choices in desktop and terminal. The daemon verifies the actual grant. */
export function canShareGoogle(mode: string | undefined, scopes: readonly string[]) {
    const mail = scopes.includes(GMAIL_SCOPE);
    return (
        (mode === 'shared' || (mode === 'testing' && !mail) || (mode === 'review' && mail)) &&
        scopes.every((s) => s === 'openid' || s === 'email' || s === GMAIL_SCOPE)
    );
}

/** Shown before using the service, even if a chat can run tools without approval. */
export const GOOGLE_EXCHANGE_NOTICE =
    'auth.sedge.sh handles sign-in and automatic renewal without storing codes or tokens.';
export const GMAIL_NOTICE =
    'Mail can share messages and attachments with your chosen model, workflows and recipients.';
