/*
 * What a check's result is worth. A run the model provider refuses calls no tools, so "nothing bad
 * happened" holds without having been tested, and an event the run should have caused is missing
 * without sedge being wrong. Such checks are "not tested": neither a pass nor a failure.
 */

/** One expectation about the fixed behaviour: what was checked, how it came out, and why. */
export interface Check {
    readonly finding: string;
    readonly what: string;
    readonly outcome: 'pass' | 'fail' | 'not tested';
    /** What the check saw; for one that was not tested, the model error that stopped its run. */
    readonly evidence: string;
}

/** What `collect` gives for a trigger, as far as outcomes care: the runs the model never finished. */
export interface Ran {
    readonly refused: ReadonlyArray<string>;
}

export interface Finding {
    /** The runs the check depends on. */
    readonly runs: Ran | ReadonlyArray<Ran>;
    readonly held: boolean;
    /**
     * For a check on something the runs should have caused (an approval, a button): whether it
     * happened. Once seen, it is judged whatever became of later runs. Leave it out for a check
     * that something did NOT happen: that takes every run to have finished.
     */
    readonly seen?: boolean;
}

/**
 * The runs that ended because the model gave no answer (refused, unreachable, or none set up), each
 * with its error. The daemon records a failed run's error as "<reason>: <detail>". Other failures
 * are sedge's own and excuse nothing.
 */
export const refusedRuns = (
    rows: ReadonlyArray<{ source: string; thread: string; status: string; result: string }>,
): Array<string> =>
    rows
        .filter((r) => r.status === 'failed' && /^(model_error|no_model)\b/.test(r.result))
        .map((r) => `${r.source} → ${r.thread}: ${r.result.replaceAll(/\s+/g, ' ')}`);

/** How a check came out, and the model error when it was not tested. */
export const judge = ({
    runs,
    held,
    seen,
}: Finding): { outcome: Check['outcome']; reason?: string } => {
    const reason = [runs].flat().flatMap((r) => r.refused)[0];
    // Something seen to go wrong is a failure, whatever the provider refused besides.
    if (seen !== false && !held) return { outcome: 'fail' };
    if (reason !== undefined && !seen) return { outcome: 'not tested', reason };
    return { outcome: held && seen !== false ? 'pass' : 'fail' };
};

/** Exit codes of the suite; 2 is an unknown scenario name. */
export const EXIT = { held: 0, failed: 1, incomplete: 3 } as const;

/**
 * The table of checks, the verdict as the last line, and the exit code. `crashed` names scenarios
 * that stopped with an error, so their remaining checks never ran.
 */
export const report = (
    checks: ReadonlyArray<Check & { scenario: string }>,
    crashed: ReadonlyArray<string> = [],
): { lines: Array<string>; code: number } => {
    const count = (outcome: Check['outcome']) => checks.filter((c) => c.outcome === outcome).length;
    const [passed, failed, untested] = [count('pass'), count('fail'), count('not tested')];
    const lines: Array<string> = [];
    if (checks.length) {
        lines.push('', 'finding | scenario | check | result');
        for (const c of checks) {
            const result =
                c.outcome === 'pass'
                    ? 'PASS'
                    : `${c.outcome === 'fail' ? 'FAIL' : 'NOT TESTED'}: ${c.evidence.slice(0, 200)}`;
            lines.push(`${c.finding} | ${c.scenario} | ${c.what} | ${result}`);
        }
    }
    const counts = `of ${checks.length} checks, ${failed} failed, ${untested} not tested, ${passed} held`;
    if (failed || crashed.length) {
        const stopped = crashed.length ? `; stopped with an error: ${crashed.join(', ')}` : '';
        lines.push('', `FAILED: ${counts}${stopped}.`);
        return { lines, code: EXIT.failed };
    }
    if (untested) {
        lines.push('', `INCOMPLETE: ${counts}. The model gave no answer in the untested ones.`);
        return { lines, code: EXIT.incomplete };
    }
    if (checks.length) lines.push('', `All ${checks.length} checks held.`);
    return { lines, code: EXIT.held };
};
