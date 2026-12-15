// The marks for what sedge integrates with, as image sources: brands from Simple Icons
// (brand-icons.gen.ts, CC0, pinned), drawn in one colour; Microsoft's four squares unmodified (its
// guidelines allow the mark to show an integration; Simple Icons doesn't carry it); and neutral
// icons, never a made-up brand mark, for anything else.
import { BRANDS, type Brand } from './brand-icons.gen';

/** Neutral line icons, in the app's own style. */
const NEUTRAL: Record<string, string> = {
    chat: '<path d="M4 5h16v11H9l-5 4Z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    local: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>',
    mcp: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
    sparkle:
        '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
    files: '<path d="M3 6.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    command: '<path d="m4 17 6-5-6-5"/><path d="M12 19h8"/>',
    feed: '<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>',
    stream: '<path d="M3 12h3l3-8 4 16 3-8h5"/>',
    webhook: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
    system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    presence: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/>',
    syslog: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    weather:
        '<path d="M6 15a4 4 0 1 1 0-8 6 6 0 0 1 11.7 1.7A3.2 3.2 0 1 1 18 15Z"/><path d="m8 18-1 2m6-2-1 3m6-3-1 2"/>',
    ftp: '<path d="M4 13v6h16v-6M12 15V4m-5 5 5-5 5 5"/>',
    modbus: '<path d="M4 18a10 10 0 1 1 16 0ZM12 14l5-6"/><circle cx="12" cy="14" r="1"/>',
    serial: '<path d="M6 8h12v3a6 6 0 0 1-12 0ZM9 3v5m6-5v5m-3 9v4"/>',
    onvif: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
    'home-assistant':
        '<path d="m3 11 9-8 9 8M5 10v10h14V10M12 20v-6"/><circle cx="12" cy="12" r="2"/>',
    bluesky: '<path d="M3 5h18v11H9l-6 4zM7 9h10M7 12h6"/>',
    'npm-version': '<path d="M12 3 3 7v10l9 4 9-4V7ZM3 7l9 4 9-4M12 11v10M8 5l9 4"/>',
    uptime: '<circle cx="12" cy="12" r="9"/><path d="M3 12h5l2-4 4 8 2-4h5"/>',
    statuspage: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    'web-value': '<path d="M4 4v16h16M8 14l4-4 3 3 5-7"/>',
    package:
        '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m12 12 8-4.5M12 12v9M12 12 4 7.5"/>',
    model: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
};

const MICROSOFT =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 23 23"><path fill="#f25022" d="M1 1h10v10H1z"/><path fill="#7fba00" d="M12 1h10v10H12z"/><path fill="#00a4ef" d="M1 12h10v10H1z"/><path fill="#ffb900" d="M12 12h10v10H12z"/></svg>';

const uri = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

/** A connector's or provider's mark, as an image source, drawn in `color` (brands and neutral icons alike). */
export function markSource(name: string, color: string): string {
    if (name === 'microsoft') return uri(MICROSOFT);
    if (name in BRANDS)
        return uri(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="${BRANDS[name as Brand].path}"/></svg>`,
        );
    return uri(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${NEUTRAL[name] ?? NEUTRAL.package}</svg>`,
    );
}

/** The mark for a first-party connector kind (by its kind or package name). */
export function kindMark(name: string): string {
    const n = name.toLowerCase();
    if (n.includes('telegram')) return 'telegram';
    if (n.includes('github')) return 'github';
    if (n.includes('slack')) return 'chat';
    if (n.includes('whatsapp')) return 'whatsapp';
    if (n.includes('imessage')) return 'imessage';
    if (n.includes('discord')) return 'discord';
    if (n.includes('ntfy')) return 'ntfy';
    if (n.includes('mqtt')) return 'mqtt';
    if (n.includes('gmail')) return 'gmail';
    if (n.includes('calendar')) return 'calendar';
    if (n.includes('mail') || n === 'smtp') return 'mail';
    if (/^(matrix|zulip|mattermost|rocketchat)(-|$)/.test(n)) return 'chat';
    if (n.includes('google')) return 'google';
    if (n.includes('microsoft') || n.includes('outlook')) return 'microsoft';
    if (n in NEUTRAL) return n;
    if (n.includes('web')) return 'web';
    if (n.includes('local')) return 'local';
    return 'package';
}

/** The mark for a model provider (pi's provider id), or null for a neutral letter tile. */
export function providerMark(id: string): string | null {
    const rules: Array<[RegExp, string]> = [
        [/^anthropic/, 'anthropic'],
        [/^google-vertex/, 'googlecloud'],
        [/^google|^gemini/, 'googlegemini'],
        [/^mistral/, 'mistralai'],
        [/^huggingface/, 'huggingface'],
        [/^openrouter/, 'openrouter'],
        [/^deepseek/, 'deepseek'],
        [/^ollama/, 'ollama'],
        [/^cloudflare/, 'cloudflare'],
        [/^minimax/, 'minimax'],
        [/^(moonshot|kimi)/, 'moonshotai'],
        [/^(alibaba|qwen|dashscope)/, 'alibabacloud'],
        [/^nvidia/, 'nvidia'],
        [/^vercel/, 'vercel'],
        [/^perplexity/, 'perplexity'],
    ];
    return rules.find(([re]) => re.test(id))?.[1] ?? null;
}
