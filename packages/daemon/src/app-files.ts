import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
    AppEntry,
    appProblems,
    pageProblems,
    DashboardEntry,
    loadConfig,
    saveConfig,
    type SedgeConfig,
    type SedgePaths,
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
    const config = await loadConfig(paths);
    await mkdir(paths.apps, { recursive: true });
    await writeFile(pageFile(paths, name), html);
    await saveConfig(paths, { ...config, apps: { ...config.apps, [name]: entry } });
};

/** Removes an app's entry and page, and takes it off every dashboard; false when there's none. */
export const deleteApp = async (paths: SedgePaths, name: string) => {
    const config = await loadConfig(paths);
    if (!config.apps?.[name]) return false;
    const { [name]: _gone, ...apps } = config.apps;
    const dashboards = Object.fromEntries(
        Object.entries(config.dashboards ?? {}).map(([d, board]) => [
            d,
            { ...board, tiles: board.tiles.filter((t) => t.app !== name) },
        ]),
    );
    await saveConfig(paths, { ...config, apps, dashboards });
    await rm(pageFile(paths, name), { force: true });
    return true;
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
    const config = await loadConfig(paths);
    await saveConfig(paths, { ...config, dashboards: { ...config.dashboards, [name]: dashboard } });
};

export const deleteDashboard = async (paths: SedgePaths, name: string) => {
    const config = await loadConfig(paths);
    if (!config.dashboards?.[name]) return false;
    const { [name]: _gone, ...rest } = config.dashboards;
    await saveConfig(paths, { ...config, dashboards: rest });
    return true;
};
