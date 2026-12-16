/** Both preference adapters keep what was saved, and read a missing or damaged value as "nothing saved". */
import { describe, expect, it } from "vitest";
import { createBrowserPreferences } from "../../src/adapters/browser/browserPreferences";
import { createPptbPreferences } from "../../src/adapters/pptb/pptbPreferences";

describe("browser preferences", () => {
    it("returns what was saved, also to a new instance on the same storage", async () => {
        const storage = new Map<string, string>();
        const backing = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) };
        await createBrowserPreferences(backing).set("layout", { explorerWidth: 300 });
        expect(await createBrowserPreferences(backing).get("layout")).toEqual({ explorerWidth: 300 });
    });

    it("reads nothing saved, a damaged value or blocked storage as undefined", async () => {
        const damaged = createBrowserPreferences({ getItem: () => "{not json", setItem: () => undefined });
        expect(await damaged.get("layout")).toBeUndefined();
        const empty = createBrowserPreferences({ getItem: () => null, setItem: () => undefined });
        expect(await empty.get("layout")).toBeUndefined();
        const blocked = createBrowserPreferences({
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => undefined,
        });
        expect(await blocked.get("layout")).toBeUndefined();
    });

    it("rejects a write the storage refuses, so the caller can ignore it knowingly", async () => {
        const full = createBrowserPreferences({
            getItem: () => null,
            setItem: () => {
                throw new Error("quota");
            },
        });
        await expect(full.set("layout", 1)).rejects.toThrow("quota");
    });
});

describe("PPTB preferences", () => {
    it("stores and reads through the host's tool settings", async () => {
        const store: Record<string, unknown> = {};
        const prefs = createPptbPreferences({
            get: (key) => Promise.resolve(store[key]),
            set: (key, value) => {
                store[key] = value;
                return Promise.resolve();
            },
        });
        await prefs.set("layout", { dockHeight: 400 });
        expect(store).toEqual({ layout: { dockHeight: 400 } });
        expect(await prefs.get("layout")).toEqual({ dockHeight: 400 });
        expect(await prefs.get("other")).toBeUndefined();
    });
});

describe("browser preferences without usable storage", () => {
    it("is created and reads nothing even when touching local storage throws", async () => {
        const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            get() {
                throw new Error("SecurityError");
            },
        });
        try {
            const prefs = createBrowserPreferences();
            expect(await prefs.get("layout")).toBeUndefined();
        } finally {
            if (original) Object.defineProperty(globalThis, "localStorage", original);
        }
    });
});
