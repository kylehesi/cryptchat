// The camera's quick reaction to a link that suddenly gets much slower. Pure logic, no timers.
//
// WebRTC lowers the resolution by itself, but only after ~10 s when the bandwidth collapses, and
// until then oversized frames freeze the picture and break up the voice (measured, ARCHITECTURE
// §9). So the camera compares its bitrate budget with these steps every BUDGET_CHECK_MS: down at
// once, up one step at a time. In between, WebRTC keeps fine-tuning.

export const BUDGET_CHECK_MS = 500;

/** Below `needs` bits per second the picture is at most this high. */
const STEPS = [
  { height: Infinity, needs: 0 },
  { height: 540, needs: 200_000 },
  { height: 360, needs: 80_000 },
];
const ROOM = 1.5; // step up only with this much more than the step needs...
const CHECKS_TO_STEP_UP = 6; // ...for 3 s
const CHECKS_TO_SETTLE = 4; // the first 2 s say nothing: the estimate is still climbing

export class Budget {
  #step = 0;
  #roomFor = 0;
  #checks = 0;

  /** Highest picture the budget allows (Infinity = no limit). */
  get maxHeight() {
    return STEPS[this.#step].height;
  }

  /** Returns true if maxHeight changed. */
  check(bitsPerSecond) {
    this.#checks += 1;
    if (this.#checks <= CHECKS_TO_SETTLE) return false;

    const needed = STEPS.findLastIndex((step) => bitsPerSecond < step.needs);
    if (needed > this.#step) return this.#go(needed);

    if (this.#step === 0) return false;
    this.#roomFor = bitsPerSecond > STEPS[this.#step].needs * ROOM ? this.#roomFor + 1 : 0;
    return this.#roomFor >= CHECKS_TO_STEP_UP && this.#go(this.#step - 1);
  }

  #go(step) {
    this.#step = step;
    this.#roomFor = 0;
    return true;
  }
}
