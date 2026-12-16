/** Settings in the browser's local storage (npm run dev), so the demo keeps its run log across reloads. */
import type { SettingsStore } from "../../core/ports";

const PREFIX = "tdg:";

export function createBrowserSettings(storage: Pick<Storage, "getItem" | "setItem"> = localStorage): SettingsStore {
    return {
        get(key) {
            const stored = storage.getItem(PREFIX + key);
            if (stored === null) return Promise.resolve(undefined);
            try {
                return Promise.resolve(JSON.parse(stored) as unknown);
            } catch {
                return Promise.resolve(undefined);
            }
        },
        set(key, value) {
            try {
                storage.setItem(PREFIX + key, JSON.stringify(value));
                return Promise.resolve();
            } catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error(String(error)));
            }
        },
    };
}
