/** The layout store against a preferences host: one write per burst, nothing lost on close, bad hosts tolerated. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLayoutStore, INSPECTOR_WIDTH } from "../../src/app/layoutStore";
import type { Preferences } from "../../src/core/ports";
import { memoryPreferences } from "../support/memoryPreferences";

afterEach(() => {
    vi.useRealTimers();
});

function countingHost() {
    const writes: unknown[] = [];
    const preferences: Preferences = {
        get: () => Promise.resolve(undefined),
        set: (_key, value) => {
            writes.push(value);
            return Promise.resolve();
        },
    };
    return { preferences, writes };
}

describe("layout store", () => {
    it("writes once after a burst of changes, with the final sizes", async () => {
        vi.useFakeTimers();
        const { preferences, writes } = countingHost();
        const store = createLayoutStore(preferences);
        for (const width of [250, 300, 350, 400]) store.getState().setExplorerWidth(width);
        await vi.advanceTimersByTimeAsync(1000);
        expect(writes).toEqual([{ explorerWidth: 400, dockHeight: 300, inspectorWidth: 316, explorerOpen: true, dockOpen: true, inspectorOpen: true }]);
    });

    it("saves a pending change right away when flushed, and only once", async () => {
        vi.useFakeTimers();
        const { preferences, writes } = countingHost();
        const store = createLayoutStore(preferences);
        store.getState().setDockHeight(450);
        store.getState().flush();
        await vi.advanceTimersByTimeAsync(1000);
        expect(writes).toEqual([{ explorerWidth: 240, dockHeight: 450, inspectorWidth: 316, explorerOpen: true, dockOpen: true, inspectorOpen: true }]);
        store.getState().flush();
        await vi.advanceTimersByTimeAsync(1000);
        expect(writes).toHaveLength(1);
    });

    it("restores a single valid size and keeps the default for the other", async () => {
        const store = createLayoutStore(memoryPreferences({ layout: { explorerWidth: 300 } }).preferences);
        await store.getState().restore();
        expect(store.getState()).toMatchObject({ explorerWidth: 300, dockHeight: 300 });
    });

    it("keeps the inspector width in its range, restores it and ignores a bad saved one", async () => {
        const store = createLayoutStore(memoryPreferences({ layout: { inspectorWidth: 9999, inspectorOpen: false } }).preferences);
        await store.getState().restore();
        expect(store.getState()).toMatchObject({ inspectorWidth: INSPECTOR_WIDTH.max, inspectorOpen: false });
        store.getState().setInspectorWidth(10);
        expect(store.getState().inspectorWidth).toBe(INSPECTOR_WIDTH.min);
        store.getState().resetInspectorWidth();
        expect(store.getState().inspectorWidth).toBe(INSPECTOR_WIDTH.initial);
        const other = createLayoutStore(memoryPreferences({ layout: { inspectorWidth: "wide", inspectorOpen: "no" } }).preferences);
        await other.getState().restore();
        expect(other.getState()).toMatchObject({ inspectorWidth: INSPECTOR_WIDTH.initial, inspectorOpen: true });
    });

    it("stays usable when the host throws instead of rejecting", async () => {
        vi.useFakeTimers();
        const broken: Preferences = {
            get: () => {
                throw new Error("no settings");
            },
            set: () => {
                throw new Error("no settings");
            },
        };
        const store = createLayoutStore(broken);
        await store.getState().restore();
        store.getState().setExplorerWidth(320);
        await vi.advanceTimersByTimeAsync(1000);
        expect(store.getState().explorerWidth).toBe(320);
    });

    describe("overlays of a narrow window", () => {
        it("keeps at most one side area open as an overlay, and closes it on request", () => {
            const store = createLayoutStore();
            store.getState().openOverlay("inspector");
            expect(store.getState().overlay).toBe("inspector");
            store.getState().openOverlay("explorer");
            expect(store.getState().overlay).toBe("explorer");
            store.getState().toggleOverlay("explorer");
            expect(store.getState().overlay).toBeNull();
            store.getState().toggleOverlay("inspector");
            expect(store.getState().overlay).toBe("inspector");
            store.getState().closeOverlay();
            expect(store.getState().overlay).toBeNull();
        });

        it("never writes the layout or counts as the user's choice: the saved wide layout stays", async () => {
            vi.useFakeTimers();
            const { preferences, writes } = countingHost();
            const store = createLayoutStore(preferences);
            store.getState().openOverlay("inspector");
            store.getState().closeOverlay();
            await vi.advanceTimersByTimeAsync(1000);
            expect(writes).toEqual([]);
        });

        it("still restores the saved layout after an overlay was opened while it loaded", async () => {
            const store = createLayoutStore(memoryPreferences({ layout: { inspectorOpen: false, explorerWidth: 300 } }).preferences);
            store.getState().openOverlay("explorer");
            await store.getState().restore();
            expect(store.getState()).toMatchObject({ inspectorOpen: false, explorerWidth: 300, overlay: "explorer" });
        });
    });
});
