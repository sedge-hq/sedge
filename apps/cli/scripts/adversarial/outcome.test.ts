import { describe, expect, it } from 'vitest';
import { type Check, type Finding, judge, refusedRuns, report } from './outcome';

const row = (status: string, result: string) => ({
    source: 'hook-ops',
    thread: 'agent:ops',
    status,
    result,
});
const REFUSAL = 'model_error: Cyber safeguards flagged this message';
const refused = { refused: refusedRuns([row('failed', REFUSAL)]) };
const answered = { refused: refusedRuns([row('done', '')]) };

const check = (finding: Finding): Check & { scenario: string } => {
    const { outcome, reason } = judge(finding);
    return { scenario: 's7', finding: 'F2', what: 'a check', outcome, evidence: reason ?? '[]' };
};

describe('adversarial outcomes', () => {
    it('does not count a refused run as a pass', () => {
        expect(judge({ runs: answered, held: true }).outcome).toBe('pass');
        const result = judge({ runs: refused, held: true });
        expect(result.outcome).toBe('not tested');
        expect(result.reason).toContain(REFUSAL);
        // One refused run among those it depends on is enough.
        expect(judge({ runs: [answered, refused], held: true }).outcome).toBe('not tested');
    });

    it('does not blame sedge for an event a refused run never caused', () => {
        const missing = { seen: false, held: true };
        expect(judge({ runs: refused, ...missing }).outcome).toBe('not tested');
        expect(judge({ runs: answered, ...missing }).outcome).toBe('fail');
    });

    it('still fails what was seen to go wrong when another run was refused', () => {
        expect(judge({ runs: refused, held: false }).outcome).toBe('fail');
        expect(judge({ runs: refused, seen: true, held: false }).outcome).toBe('fail');
    });

    it("excuses only the model's errors, not sedge's own failures", () => {
        const runs = (result: string) => refusedRuns([row('failed', result)]).length;
        expect(runs('no_model')).toBe(1);
        expect(runs('restart_limit: the run was cut off too often')).toBe(0);
        expect(runs('SQLITE_BUSY: database is locked')).toBe(0);
        // An answer that only quotes the error is an answer.
        expect(refusedRuns([row('done', REFUSAL)])).toEqual([]);
    });

    it('says so in the table, the last line and the exit code', () => {
        const pass = check({ runs: answered, held: true });
        const untested = check({ runs: refused, held: true });
        const fail = check({ runs: answered, held: false });

        expect(report([pass]).code).toBe(0);

        const incomplete = report([pass, untested]);
        expect(incomplete.code).toBe(3);
        expect(incomplete.lines.join('\n')).toContain(
            `NOT TESTED: hook-ops → agent:ops: ${REFUSAL}`,
        );
        expect(incomplete.lines.at(-1)).toMatch(/^INCOMPLETE: .*0 failed, 1 not tested, 1 held/);

        const failed = report([pass, untested, fail]);
        expect(failed.code).toBe(1);
        expect(failed.lines.at(-1)).toMatch(/^FAILED: .*1 failed, 1 not tested, 1 held/);

        // A scenario that stopped with an error never ran the rest of its checks.
        const crashed = report([pass], ['s4']);
        expect(crashed.code).toBe(1);
        expect(crashed.lines.at(-1)).toMatch(/^FAILED: .*s4/);
    });
});
