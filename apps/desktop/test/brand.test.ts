import { describe, expect, it } from 'vitest';
import { kindMark, markSource, providerMark } from '../src/brand';
import { BRANDS, SIMPLE_ICONS_VERSION } from '../src/brand-icons.gen';

const svg = (source: string) =>
    decodeURIComponent(source.replace(/^data:image\/svg\+xml;utf8,/, ''));

describe('brand marks', () => {
    it('draws Google’s mark from Simple Icons, not a made-up glyph', () => {
        expect(kindMark('google')).toBe('google');
        expect(svg(markSource('google', '#fff'))).toContain(BRANDS.google.path);
        expect(SIMPLE_ICONS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('draws Microsoft’s four squares in their own colours', () => {
        const mark = svg(markSource(kindMark('microsoft'), '#fff'));
        for (const colour of ['#f25022', '#7fba00', '#00a4ef', '#ffb900'])
            expect(mark).toContain(colour);
    });

    it('uses a neutral icon for what has no licensed mark', () => {
        // Slack and OpenAI aren't in Simple Icons: no brand path, the app's own line icon.
        expect(kindMark('slack')).toBe('chat');
        expect(providerMark('openai')).toBeNull();
        expect(providerMark('xai')).toBeNull();
        expect(svg(markSource('chat', '#fff'))).toContain('stroke="#fff"');
    });

    it('draws each chat channel with its own mark', () => {
        for (const [kind, mark] of [
            ['telegram', 'telegram'],
            ['whatsapp', 'whatsapp'],
            ['imessage', 'imessage'],
            ['discord', 'discord'],
            ['ntfy', 'ntfy'],
        ] as const) {
            expect(kindMark(kind)).toBe(mark);
            expect(svg(markSource(kindMark(kind), '#fff'))).toContain(BRANDS[mark].path);
        }
    });

    it('maps the providers sedge signs in to onto their marks', () => {
        expect(providerMark('anthropic')).toBe('anthropic');
        expect(providerMark('google')).toBe('googlegemini');
        expect(providerMark('google-vertex')).toBe('googlecloud');
        expect(providerMark('mistral')).toBe('mistralai');
        expect(providerMark('huggingface')).toBe('huggingface');
        for (const id of ['anthropic', 'google', 'openrouter', 'deepseek', 'kimi-coding'])
            expect(providerMark(id)! in BRANDS).toBe(true);
    });

    it('draws each first-party connector with a mark it has', () => {
        for (const kind of [
            'telegram',
            'slack',
            'discord',
            'ntfy',
            'mail',
            'github',
            'web',
            'local',
            'mqtt',
            'calendar',
        ])
            expect(markSource(kindMark(kind), '#000')).toMatch(/^data:image\/svg\+xml/);
        expect(kindMark('telegram') in BRANDS).toBe(true);
        expect(kindMark('mqtt') in BRANDS).toBe(true);
        expect(kindMark('discord') in BRANDS).toBe(true);
    });
});
