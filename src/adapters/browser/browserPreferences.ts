/** Preferences in a plain browser (npm run dev): the page's local storage, under a prefix of our own. */
import type { Preferences } from "../../core/ports";

const PREFIX = "tdg:";

/** `storage` is looked up on use: a browser that blocks local storage throws on the first touch, not at start. */
export function createBrowserPreferences(storage?: Pick<Storage, "getItem" | "setItem">): Preferences {
    const backing = () => storage ?? localStorage;
    return {
        get(key) {
            try {
                const raw = backing().getItem(PREFIX + key);
                return Promise.resolve(raw === null ? undefined : (JSON.parse(raw) as unknown));
            } catch {
                // Blocked storage or a value somebody else wrote: behave as if nothing was saved.
                return Promise.resolve(undefined);
            }
        },
        set(key, value) {
            try {
                backing().setItem(PREFIX + key, JSON.stringify(value));
                return Promise.resolve();
            } catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error("Storage refused the value"));
            }
        },
    };
}
