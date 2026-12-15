import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';

// Five cells at every step, including the seed. Keep the message in the same column.
const blades = [
    '  ▂  ',
    ' ▂▄  ',
    ' ▄▆▂ ',
    '▂▆█▄ ',
    '▄▇█▆▂',
    '▆▅█▇▄',
    '▆▄▇▆▃',
    '▄▂▆▄ ',
    '▂ ▄▂ ',
    '  ▂  ',
];
export const growth = (theme: Theme) => ({
    frames: blades.map((frame) => theme.fg('success', frame)),
    intervalMs: 145,
});

// Slash commands don't use pi's model spinner. Run only while there's a pending request.
export async function withGrowth<A>(ctx: ExtensionContext, label: string, work: () => Promise<A>) {
    if (ctx.mode !== 'tui') return work();
    const { frames, intervalMs } = growth(ctx.ui.theme);
    let frame = 0;
    const draw = () =>
        ctx.ui.setStatus('sedge-extensions', frames[frame++ % frames.length] + ' ' + label);
    draw();
    const timer = setInterval(draw, intervalMs);
    try {
        return await work();
    } finally {
        clearInterval(timer);
        ctx.ui.setStatus('sedge-extensions', undefined);
    }
}
