/**
 * Seeded randomness, so the preview and the run show the same values for the same seed.
 * mulberry32: small, fast and good enough for test data (not for security).
 */

export interface Random {
    /** A number in [0, 1). */
    next(): number;
}

export function seededRandom(seed: number): Random {
    let state = seed >>> 0;
    return {
        next() {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        },
    };
}

/** A seed for one part of a run (e.g. a card), so adding a card does not change the values of the others. */
export function deriveSeed(seed: number, key: string): number {
    let hash = seed >>> 0;
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
    return hash;
}

/** A whole number in [min, max]. */
export function integerIn(random: Random, min: number, max: number): number {
    return min + Math.floor(random.next() * (max - min + 1));
}
