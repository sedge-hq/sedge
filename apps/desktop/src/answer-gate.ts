/**
 * When an answer to a held call may go out. Answering one call, or a new one arriving, moves the
 * cards: the one under the pointer is then a different call. So one answer at a time, and none
 * until the list has stood still for `quietMs`; a second click on Approve can't land on the call
 * that slid into its place. Plain logic (no nsh), so it can be tested on its own.
 */
export class AnswerGate {
    private busy = false;
    private quietUntil = 0;
    private shown: ReadonlyArray<string> = [];

    constructor(
        private readonly quietMs = 800,
        private readonly focusMs = 1500,
    ) {}

    /**
     * The window just took the keyboard focus (it opened, or came to the front). Space and Return
     * press the focused button, so keys typed for another app a moment ago must not approve.
     */
    focused(now: number): void {
        this.quietUntil = Math.max(this.quietUntil, now + this.focusMs);
    }

    /** Whether an answer may go out now. */
    open(now: number): boolean {
        return !this.busy && now >= this.quietUntil;
    }

    /** Claims the gate for one answer: false when it isn't open, and nothing should be sent. */
    begin(now: number): boolean {
        if (!this.open(now)) return false;
        this.busy = true;
        return true;
    }

    /** The answer is done (sent or failed): the list is about to move. */
    end(now: number): void {
        this.busy = false;
        this.quietUntil = Math.max(this.quietUntil, now + this.quietMs);
    }

    /**
     * The held calls on screen now, by id in their order. A change that moves a card (one added
     * above it, one before it gone) closes the gate for a moment; one added below doesn't. Returns whether the
     * gate closed.
     */
    showing(ids: ReadonlyArray<string>, now: number): boolean {
        const moved = ids.some((id, at) => at < this.shown.length && this.shown[at] !== id);
        this.shown = ids;
        if (!moved) return false;
        this.quietUntil = Math.max(this.quietUntil, now + this.quietMs);
        return true;
    }

    /** When the gate opens again (0 when it's open or answering). */
    opensAt(now: number): number {
        return !this.busy && now < this.quietUntil ? this.quietUntil : 0;
    }
}
