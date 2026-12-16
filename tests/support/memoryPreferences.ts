import type { Preferences } from "../../src/core/ports";

/** Preferences kept in a map; `saved` is what a later window would find. */
export function memoryPreferences(initial: Record<string, unknown> = {}) {
    const saved = new Map<string, unknown>(Object.entries(initial));
    const preferences: Preferences = {
        get: (key) => Promise.resolve(saved.get(key)),
        set: (key, value) => {
            saved.set(key, value);
            return Promise.resolve();
        },
    };
    return { preferences, saved };
}
