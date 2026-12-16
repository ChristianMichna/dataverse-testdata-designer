import type { SettingsStore } from "../../src/core/ports";

/** Tool settings kept in memory; `values` shows what a restart of the tool would find. */
export function memorySettings(initial: Record<string, unknown> = {}) {
    const values = new Map<string, unknown>(Object.entries(initial));
    const settings: SettingsStore = {
        get: (key) => Promise.resolve(values.get(key)),
        set: (key, value) => {
            // Settings are stored as JSON, so what comes back never shares objects with what went in.
            values.set(key, JSON.parse(JSON.stringify(value)) as unknown);
            return Promise.resolve();
        },
    };
    return { settings, values };
}
