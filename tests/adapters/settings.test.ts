/**
 * The settings adapters: values come back as they went in, a missing key is undefined, and a failing
 * store rejects, so the run log can say it was not saved.
 */
import { describe, expect, it } from "vitest";
import { createBrowserSettings } from "../../src/adapters/browser/browserSettings";
import { createPptbSettings } from "../../src/adapters/pptb/pptbSettings";

function storage(initial: Record<string, string> = {}, fails = false) {
    const items = new Map(Object.entries(initial));
    return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => {
            if (fails) throw new Error("Quota exceeded");
            items.set(key, value);
        },
    };
}

describe("browser settings", () => {
    it("keeps JSON values and knows nothing about other keys", async () => {
        const settings = createBrowserSettings(storage());
        await settings.set("runLog", [{ runId: "ABCDE" }]);
        expect(await settings.get("runLog")).toEqual([{ runId: "ABCDE" }]);
        expect(await settings.get("other")).toBeUndefined();
    });

    it("rejects a damaged value and a full storage instead of passing them off as empty", async () => {
        await expect(createBrowserSettings(storage({ "tdg:runLog": "{oops" })).get("runLog")).rejects.toThrow("damaged");
        await expect(createBrowserSettings(storage({}, true)).set("runLog", [])).rejects.toThrow("Quota exceeded");
    });
});

describe("PPTB settings", () => {
    it("reads and writes through the host's tool settings", async () => {
        const stored = new Map<string, unknown>();
        const settings = createPptbSettings({
            get: (key: string) => Promise.resolve(stored.get(key)),
            set: (key: string, value: unknown) => {
                stored.set(key, value);
                return Promise.resolve();
            },
        });
        await settings.set("runLog", []);
        expect(await settings.get("runLog")).toEqual([]);
        expect(await settings.get("missing")).toBeUndefined();
    });
});
