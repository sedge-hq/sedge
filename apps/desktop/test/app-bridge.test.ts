import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BRIDGE as NAMES } from '../../../packages/core/src/apps';
import { BRIDGE } from '../src/app-page';

/** Runs the bridge script against a stand-in window and returns `window.sedge`. */
const bridge = () => {
    const window = {
        nsh: { postMessage: () => undefined },
        addEventListener: () => undefined,
    } as Record<string, unknown>;
    runInNewContext(BRIDGE, {
        window,
        document: { documentElement: { dataset: {} } },
        queueMicrotask: () => undefined,
    });
    return window.sedge as object;
};

describe("an app page's bridge", () => {
    it('has exactly what save_app tells a model it has, so a page that passes the check runs', () => {
        expect(Object.keys(bridge()).toSorted()).toEqual([...NAMES].toSorted());
    });
});
