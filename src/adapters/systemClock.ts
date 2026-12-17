/** The real clock for the request governor (see core/governor): the system time, real waiting and real randomness. */
import type { GovernorClock } from "../core/governor";

export const systemClock: GovernorClock = {
    now: () => Date.now(),
    sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    random: () => Math.random(),
};
