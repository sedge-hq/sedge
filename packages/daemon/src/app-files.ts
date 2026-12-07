import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
    AppEntry,
    appProblems,
    pageProblems,
    DashboardEntry,
    updateConfig,
    type SedgeConfig,
    type SedgePaths,
    lookProblems,
} from '@sedge-hq/core';
import { Result, Schema } from 'effect';

/**
 * Apps and dashboards on disk: entries in config.json, pages in the apps folder. Shared by the
 * Apps service (the desktop app's calls) and setup (an agent's, once you approve), which sits
 * below the agent and can't use the service.
 */

export const pageFile = (paths: SedgePaths, name: string) => join(paths.apps, `${name}.html`);

/** The largest page an app may have: an app is a page, not a site. */
export const PAGE_LIMIT = 2 * 1024 * 1024;

/** An app's entry and page checked against this sedge; what's wrong, in words, when anything is. */
export const checkApp = (
    config: SedgeConfig,
    name: string,
    raw: unknown,
    html: string,
): { readonly entry: AppEntry } | { readonly problem: string } => {
    const decoded = Schema.decodeUnknownResult(AppEntry)(raw);
    if (Result.isFailure(decoded))
        return { problem: `That isn't an app's entry: ${String(decoded.failure).slice(0, 400)}` };
    const problems = appProblems(name, decoded.success, {
        apps: [...Object.keys(config.apps ?? {}), name],
        workflows: Object.keys(config.workflows ?? {}),
    });
    if (!html.trim()) problems.push('Its page is empty.');
    else problems.push(...pageProblems(html, decoded.success));
    if (html.length > PAGE_LIMIT) problems.push('Its page is over 2 MB.');
    return problems.length > 0 ? { problem: problems.join(' ') } : { entry: decoded.success };
};

export const writeApp = async (paths: SedgePaths, name: string, entry: AppEntry, html: string) => {
    await mkdir(paths.apps, { recursive: true });
    await writeFile(pageFile(paths, name), html);
    await updateConfig(paths, (config) => ({ ...config, apps: { ...config.apps, [name]: entry } }));
};

/** Removes an app's entry and page, and takes it off every dashboard; false when there's none. */
export const deleteApp = async (paths: SedgePaths, name: string) => {
    let had = false;
    await updateConfig(paths, (config) => {
        if (!config.apps?.[name]) return config;
        had = true;
        const { [name]: _gone, ...apps } = config.apps;
        const dashboards = Object.fromEntries(
            Object.entries(config.dashboards ?? {}).map(([d, board]) => [
                d,
                { ...board, tiles: board.tiles.filter((t) => t.app !== name) },
            ]),
        );
        return { ...config, apps, dashboards };
    });
    if (had) await rm(pageFile(paths, name), { force: true });
    return had;
};

/** A dashboard checked against this sedge's apps. */
export const checkDashboard = (
    config: SedgeConfig,
    name: string,
    raw: unknown,
): { readonly dashboard: DashboardEntry } | { readonly problem: string } => {
    if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(name))
        return { problem: 'A dashboard name is lowercase letters, digits and dashes.' };
    const decoded = Schema.decodeUnknownResult(DashboardEntry)(raw);
    if (Result.isFailure(decoded))
        return { problem: `That isn't a dashboard: ${String(decoded.failure).slice(0, 300)}` };
    const missing = decoded.success.tiles.map((t) => t.app).filter((a) => !config.apps?.[a]);
    if (missing.length > 0) return { problem: `No app called ${missing.join(', ')}.` };
    const look = lookProblems(decoded.success);
    if (look.length > 0) return { problem: look.join(' ') };
    // Left out, the background stays as it is (sedge adding a tile keeps yours); `{}` is plain.
    const kept = config.dashboards?.[name]?.background;
    return {
        dashboard:
            decoded.success.background === undefined && kept
                ? { ...decoded.success, background: kept }
                : decoded.success,
    };
};

export const writeDashboard = async (
    paths: SedgePaths,
    name: string,
    dashboard: DashboardEntry,
) => {
    await updateConfig(paths, (config) => ({
        ...config,
        dashboards: { ...config.dashboards, [name]: dashboard },
    }));
};

export const deleteDashboard = async (paths: SedgePaths, name: string) => {
    let had = false;
    await updateConfig(paths, (config) => {
        if (!config.dashboards?.[name]) return config;
        had = true;
        const { [name]: _gone, ...rest } = config.dashboards;
        return { ...config, dashboards: rest };
    });
    return had;
};
