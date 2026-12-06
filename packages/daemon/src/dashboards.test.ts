import type { SedgeConfig } from '@sedge-hq/core';
import { describe, expect, it } from 'vitest';
import { checkDashboard } from './app-files';

const config: SedgeConfig = {
    apps: { todo: { title: 'To do' } },
    dashboards: {
        home: {
            title: 'Home',
            tiles: [{ app: 'todo', x: 0, y: 0, w: 8, h: 6 }],
            background: { picture: 'home-1.jpg', pattern: 'dots' },
        },
    },
};
const tiles = [{ app: 'todo', x: 0, y: 0, w: 12, h: 6 }];

describe("a dashboard's background", () => {
    it('stays when a change leaves it out, so moving a tile keeps your picture', () => {
        const checked = checkDashboard(config, 'home', { title: 'Home', tiles });
        expect(checked).toMatchObject({
            dashboard: { tiles, background: { picture: 'home-1.jpg', pattern: 'dots' } },
        });
    });

    it('goes plain when it is set to nothing', () => {
        const checked = checkDashboard(config, 'home', { title: 'Home', tiles, background: {} });
        expect(checked).toMatchObject({ dashboard: { background: {} } });
    });

    it('takes the fills and patterns there are or a colour or gradient of your own, and a picture only by its own name', () => {
        const ok = checkDashboard(config, 'home', {
            title: 'Home',
            tiles,
            background: { fill: 'aurora', pattern: 'grid' },
        });
        expect(ok).toMatchObject({
            dashboard: { background: { fill: 'aurora', pattern: 'grid' } },
        });
        const own = checkDashboard(config, 'home', {
            title: 'Home',
            tiles,
            background: { fill: '#1e2a3b' },
        });
        expect(own).toMatchObject({ dashboard: { background: { fill: '#1e2a3b' } } });
        const glow = {
            kind: 'radial',
            stops: ['#1e2a3b', '#3d2440', '#101418'],
            at: 'top left',
        };
        expect(
            checkDashboard(config, 'home', { title: 'Home', tiles, background: { fill: glow } }),
        ).toMatchObject({ dashboard: { background: { fill: glow } } });
        for (const background of [
            { fill: { kind: 'linear', stops: ['#000000'] } },
            {
                fill: {
                    kind: 'linear',
                    stops: ['#000000', '#111111', '#222222', '#333333', '#444444'],
                },
            },
            { fill: { kind: 'linear', stops: ['#000000', 'red'] } },
            { fill: { kind: 'linear', stops: ['#000000', '#ffffff'], angle: 400 } },
            { fill: { kind: 'radial', stops: ['#000000', '#ffffff'], at: 'center; x' } },
            { fill: { kind: 'spiral', stops: ['#000000', '#ffffff'] } },
            { fill: 'neon' },
            { fill: '#12' },
            { fill: 'red; background: url(x)' },
            { pattern: 'plaid' },
            { picture: '../../secrets.png' },
            { picture: '/Users/me/photo.jpg' },
        ])
            expect(
                checkDashboard(config, 'home', { title: 'Home', tiles, background }),
            ).toHaveProperty('problem');
    });
});
