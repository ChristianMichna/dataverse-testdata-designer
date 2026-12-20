/** The rules that decide what a narrow window shows: which areas collapse, how the plan bar compacts, which tabs fit. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EXPLORER_DEFAULTS, INSPECTOR_DEFAULTS, areaModes, dockHeightFor, fitTabs, planBarTier, sideWidth } from "../../src/app/responsive";

const width = fc.integer({ min: 300, max: 3000 });

describe("areaModes", () => {
    it("collapses the inspector below 1100 px and the explorer below 900 px, never the explorer alone", () => {
        expect(areaModes(1280)).toEqual({ explorer: "docked", inspector: "docked" });
        expect(areaModes(1100)).toEqual({ explorer: "docked", inspector: "docked" });
        expect(areaModes(1099)).toEqual({ explorer: "docked", inspector: "drawer" });
        expect(areaModes(900)).toEqual({ explorer: "docked", inspector: "drawer" });
        expect(areaModes(899)).toEqual({ explorer: "flyout", inspector: "drawer" });
        expect(areaModes(700)).toEqual({ explorer: "flyout", inspector: "drawer" });
    });

    it("keeps everything docked while no width is known", () => {
        expect(areaModes(null)).toEqual({ explorer: "docked", inspector: "docked" });
    });

    it("never docks more in a narrower window (the cascade is monotonic)", () => {
        fc.assert(
            fc.property(width, width, (a, b) => {
                const [narrow, wide] = a <= b ? [a, b] : [b, a];
                const n = areaModes(narrow);
                const w = areaModes(wide);
                if (n.explorer === "docked") expect(w.explorer).toBe("docked");
                if (n.inspector === "docked") expect(w.inspector).toBe("docked");
                // The explorer gives way after the inspector, not before.
                if (n.explorer === "flyout") expect(n.inspector).toBe("drawer");
            }),
        );
    });
});

describe("planBarTier", () => {
    it("is full from 1040 px, compact from 640 px and minimal below", () => {
        expect(planBarTier(null)).toBe("full");
        expect(planBarTier(1040)).toBe("full");
        expect(planBarTier(1039)).toBe("compact");
        expect(planBarTier(640)).toBe("compact");
        expect(planBarTier(639)).toBe("minimal");
    });
});

describe("default sizes", () => {
    it("narrows the default width of the side areas under 1280 px, and leaves a size the user chose alone", () => {
        expect(sideWidth(EXPLORER_DEFAULTS.initial, 1280, EXPLORER_DEFAULTS)).toBe(240);
        expect(sideWidth(EXPLORER_DEFAULTS.initial, 1100, EXPLORER_DEFAULTS)).toBe(208);
        expect(sideWidth(INSPECTOR_DEFAULTS.initial, 1100, INSPECTOR_DEFAULTS)).toBe(280);
        expect(sideWidth(INSPECTOR_DEFAULTS.initial, null, INSPECTOR_DEFAULTS)).toBe(316);
        expect(sideWidth(300, 1000, EXPLORER_DEFAULTS)).toBe(300);
    });

    it("makes the default dock lower in a window that is not tall, and leaves a height the user chose alone", () => {
        expect(dockHeightFor(300, 300, 744)).toBe(300);
        expect(dockHeightFor(300, 300, 644)).toBe(200);
        expect(dockHeightFor(300, 300, 584)).toBe(132);
        expect(dockHeightFor(300, 300, null)).toBe(300);
        expect(dockHeightFor(260, 300, 584)).toBe(260);
    });
});

describe("fitTabs", () => {
    const tabs = fc.array(fc.integer({ min: 40, max: 160 }), { minLength: 1, maxLength: 9 });

    it("shows every tab when they all fit, without room for an overflow button", () => {
        expect(fitTabs([100, 100, 100], 300, 60, 2)).toEqual([0, 1, 2]);
    });

    it("keeps the selected tab visible and fills the rest in order", () => {
        expect(fitTabs([100, 100, 100, 100, 100], 360, 60, 4)).toEqual([0, 1, 4]);
        expect(fitTabs([100, 100, 100, 100, 100], 360, 60, 0)).toEqual([0, 1, 2]);
    });

    it("shows the selected tab even when it alone does not fit", () => {
        expect(fitTabs([100, 100, 100], 50, 40, 1)).toEqual([1]);
    });

    it("always includes the selected tab, stays in order and uses no more room than there is", () => {
        fc.assert(
            fc.property(tabs, fc.integer({ min: 0, max: 1200 }), fc.integer({ min: 20, max: 80 }), fc.nat(), (widths, available, more, pick) => {
                const selected = pick % widths.length;
                const visible = fitTabs(widths, available, more, selected);
                expect(visible).toContain(selected);
                expect([...visible].sort((x, y) => x - y)).toEqual(visible);
                if (visible.length < widths.length) {
                    const used = visible.reduce((sum, i) => sum + (widths[i] ?? 0), 0);
                    // Only the selected tab may exceed the room.
                    expect(used <= available - more || visible.length === 1).toBe(true);
                }
            }),
        );
    });

    it("shows more tabs when there is more room", () => {
        fc.assert(
            fc.property(tabs, fc.integer({ min: 0, max: 1200 }), fc.integer({ min: 0, max: 400 }), fc.nat(), (widths, available, extra, pick) => {
                const selected = pick % widths.length;
                const few = fitTabs(widths, available, 50, selected);
                const many = fitTabs(widths, available + extra, 50, selected);
                expect(many.length).toBeGreaterThanOrEqual(few.length);
            }),
        );
    });
});
