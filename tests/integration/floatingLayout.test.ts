/**
 * The canvas runs under the floating panels; the free rectangle between them decides where cards are fitted and kept in view.
 */
import { describe, expect, it } from "vitest";
import { freeArea, freeInsets } from "../../src/app/floatingLayout";
import { headerStacked } from "../../src/app/responsive";
import { REVEAL_MARGIN, revealShift } from "../../src/ui/canvas/revealShift";

const wide = { stacked: false, explorerColumn: 240, inspectorColumn: 316, dockHeight: 300, drawerCover: 0 };

describe("what the panels cover", () => {
    it("is the header band on top, and each panel with its gaps on the other edges", () => {
        expect(freeInsets(wide)).toEqual({ top: 76, right: 16 + 316 + 16, bottom: 16 + 300 + 16, left: 16 + 240 + 16 });
    });

    it("makes room for the plan bar's own row in a narrow window and for an open drawer on the right", () => {
        const narrow = freeInsets({ ...wide, stacked: true, explorerColumn: 36, inspectorColumn: 36, drawerCover: 280 });
        expect(narrow.top).toBe(76 + 52);
        expect(narrow.left).toBe(16 + 36 + 16);
        expect(narrow.right).toBe(16 + 36 + 16 + 280);
    });

    it("leaves a free rectangle inside the canvas and never a negative size", () => {
        expect(freeArea({ width: 1400, height: 860 }, freeInsets(wide))).toEqual({ left: 272, top: 76, width: 1400 - 272 - 348, height: 860 - 76 - 332 });
        expect(freeArea({ width: 300, height: 200 }, freeInsets(wide))).toMatchObject({ width: 0, height: 0 });
    });
});

describe("the plan bar's row", () => {
    it("is shared with the pills from 1100px and stacked under them in a narrower window", () => {
        expect(headerStacked(1100)).toBe(false);
        expect(headerStacked(1099)).toBe(true);
        expect(headerStacked(null)).toBe(false);
    });
});

describe("keeping a card in the free rectangle", () => {
    const area = { left: 272, top: 76, width: 780, height: 450 };
    const home = { x: 0, y: 0, zoom: 1 };

    it("moves a card that hides under the explorer to the left edge of the free part", () => {
        const { dx } = revealShift([{ x: 100, y: 200, width: 240, height: 100 }], home, area);
        expect(100 + dx).toBe(area.left + REVEAL_MARGIN);
    });

    it("moves a card that hides under the dock above it, and leaves a visible card alone", () => {
        const hidden = revealShift([{ x: 400, y: 520, width: 240, height: 100 }], home, area);
        expect(520 + 100 + hidden.dy).toBe(area.top + area.height - REVEAL_MARGIN);
        expect(revealShift([{ x: 400, y: 200, width: 240, height: 100 }], home, area)).toEqual({ dx: 0, dy: 0 });
    });
});
