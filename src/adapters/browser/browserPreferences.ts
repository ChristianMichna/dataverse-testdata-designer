/** Preferences in a plain browser (npm run dev): the page's local storage, under a prefix of our own. */
import type { Preferences } from "../../core/ports";

const PREFIX = "tdg:";

export function createBrowserPreferences(storage: Pick<Storage, "getItem" | "setItem"> = localStorage): Preferences {
    return {
        get(key) {
            try {
                const raw = storage.getItem(PREFIX + key);
                return Promise.resolve(raw === null ? undefined : (JSON.parse(raw) as unknown));
            } catch {
                // Blocked storage or a value somebody else wrote: behave as if nothing was saved.
                return Promise.resolve(undefined);
            }
        },
        set(key, value) {
            try {
                storage.setItem(PREFIX + key, JSON.stringify(value));
                return Promise.resolve();
            } catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error("Storage refused the value"));
            }
        },
    };
}
