import { describe, expect, it } from 'vitest';
import { AnswerGate } from '../src/answer-gate';

describe('answering held calls', () => {
    it('lets a click on Approve through when the list has stood still', () => {
        const gate = new AnswerGate(800);
        gate.showing(['a', 'b'], 0);
        expect(gate.begin(1000)).toBe(true);
    });

    it("doesn't let a second click approve the call that slid into the first one's place", () => {
        const gate = new AnswerGate(800);
        gate.showing(['a', 'b'], 0);
        expect(gate.begin(1000)).toBe(true);
        // A double click: the second press arrives while the first answer is going out.
        expect(gate.begin(1100)).toBe(false);
        gate.end(1500);
        gate.showing(['b'], 1600);
        // b is now where a was, under the pointer: too soon.
        expect(gate.begin(1700)).toBe(false);
        expect(gate.begin(2300)).toBe(false);
        // Once it has stood still, b can be answered on purpose.
        expect(gate.begin(2500)).toBe(true);
    });

    it("waits when a new call appears above the one you're about to answer", () => {
        const gate = new AnswerGate(800);
        gate.showing(['b'], 0);
        expect(gate.open(5000)).toBe(true);
        gate.showing(['a', 'b'], 5000);
        expect(gate.begin(5200)).toBe(false);
        expect(gate.begin(5900)).toBe(true);
    });

    it('stays open while the list only grows below', () => {
        const gate = new AnswerGate(800);
        gate.showing(['a'], 0);
        expect(gate.showing(['a'], 3000)).toBe(false);
        expect(gate.showing(['a', 'b'], 6000)).toBe(false);
        expect(gate.begin(6100)).toBe(true);
    });

    it('ignores an answer pressed just after the window came to the front', () => {
        const gate = new AnswerGate(800, 1500);
        gate.showing(['a'], 0);
        gate.focused(10_000);
        // Space or Return typed for another app, landing on the focused Approve.
        expect(gate.begin(10_200)).toBe(false);
        expect(gate.begin(11_600)).toBe(true);
    });

    it('opens again after a failed answer, once the list settles', () => {
        const gate = new AnswerGate(800);
        expect(gate.begin(0)).toBe(true);
        gate.end(100);
        expect(gate.opensAt(200)).toBe(900);
        expect(gate.open(950)).toBe(true);
    });
});
