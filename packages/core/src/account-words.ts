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

/** This is also shown when a chat is allowed to run tools without an approval. */
export const GOOGLE_EXCHANGE_TITLE = 'Google sign-in uses auth.sedge.sh';
export const GOOGLE_EXCHANGE_NOTICE =
    'Sedge’s server can see your sign-in code and tokens during sign-in and automatic renewal. These tokens give access to your identity and email address. The server does not save them.';
export const GOOGLE_EXCHANGE_ACCESS = 'By invitation only. Gmail is excluded.';
export const GOOGLE_REVIEW_NOTICE =
    'During sign-in and automatic renewal, Sedge’s server can see your code and tokens. These tokens can read, send and permanently delete your Gmail. The server does not store them. Your computer connects to Gmail directly.';
export const GOOGLE_REVIEW_ACCESS =
    'For invited reviewers only. Mail can share messages and attachments with your selected model, workflows and recipients.';
export const GMAIL_NOTICE =
    'Mail can send messages and attachments to your selected model, workflows and recipients. Gmail requires a Google Desktop app of your own.';
