import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

/** Azure OpenAI and Microsoft Foundry: the same API under several names. */
export const isAzure = (host: string) =>
    /\.(openai|cognitiveservices|services\.ai|ai)\.azure\.(com|us|cn)$/i.test(host);

/**
 * Microsoft's own `az`, which you sign in to with your Microsoft account (`az login`). An app opened from
 * the Dock or the Start menu doesn't have your terminal's PATH, so the usual places are looked in too.
 */
export const findAz = (): string | undefined => {
    const own = process.env.SEDGE_AZ;
    if (own) return own;
    const usual =
        process.platform === 'win32'
            ? [
                  'C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\wbin',
                  'C:\\Program Files (x86)\\Microsoft SDKs\\Azure\\CLI2\\wbin',
              ]
            : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(homedir(), '.local', 'bin')];
    return (
        Bun.which('az', { PATH: [process.env.PATH ?? '', ...usual].join(delimiter) }) ?? undefined
    );
};

/** What a token for Azure's models is asked for with. */
export const AZURE_TOKEN = [
    'account',
    'get-access-token',
    '--resource',
    'https://ai.azure.com',
    '--query',
    'accessToken',
    '-o',
    'tsv',
];

/**
 * A key as pi takes one that a command prints: it's run for each request, and `az` keeps the token and
 * gets a new one when it's old.
 */
export const azureKey = (az = findAz()) =>
    `!"${(az ?? 'az').replaceAll('\\', '/')}" ${AZURE_TOKEN.join(' ')}`;
