/**
 * Panning a new card into view: the shift that keeps a card inside the canvas without moving the zoom.
 */
import { describe, expect, it } from "vitest";
import { REVEAL_MARGIN, revealShift, UNMEASURED_CARD } from "../../src/ui/canvas/revealShift";

const area = { width: 1000, height: 600 };
const home = { x: 0, y: 0, zoom: 1 };

describe("revealShift", () => {
    it("does not move the view for cards that are in view", () => {
        expect(revealShift([{ x: 100, y: 100, width: 200, height: 100 }], home, area)).toEqual({ dx: 0, dy: 0 });
        expect(revealShift([], home, area)).toEqual({ dx: 0, dy: 0 });
    });

    it("moves a card at the right and bottom edge in, leaving the margin", () => {
        const card = { x: 900, y: 550, width: 200, height: 100 };
        expect(revealShift([card], home, area)).toEqual({ dx: area.width - REVEAL_MARGIN - 1100, dy: area.height - REVEAL_MARGIN - 650 });
    });

    it("moves a card at the left and top edge in", () => {
        expect(revealShift([{ x: -300, y: -50, width: 200, height: 100 }], home, area)).toEqual({ dx: REVEAL_MARGIN + 300, dy: REVEAL_MARGIN + 50 });
    });

    it("takes pan and zoom into account", () => {
        // On screen: left 100 * 0.5 + 800 = 850, right 850 + 200 * 0.5 = 950; that is within 1000 - margin.
        expect(revealShift([{ x: 100, y: 0, width: 200, height: 100 }], { x: 800, y: 100, zoom: 0.5 }, area)).toEqual({ dx: 0, dy: 0 });
        // Further right the card ends at 800 + (200 + 200) * 0.5 = 1000 on screen, so it is 24 px past the margin.
        expect(revealShift([{ x: 200, y: 0, width: 200, height: 100 }], { x: 800, y: 100, zoom: 0.5 }, area).dx).toBe(area.width - REVEAL_MARGIN - 1000);
    });

    it("brings several cards in together, and shows the top left of a group that is too big", () => {
        const wide = [
            { x: 0, y: 100, width: 200, height: 100 },
            { x: 1500, y: 100, width: 200, height: 100 },
        ];
        // The group is wider than the canvas: the left card stays inside the margin.
        expect(revealShift(wide, home, area).dx).toBe(REVEAL_MARGIN);
    });

    it("assumes a typical card size for a card that is not measured yet", () => {
        const x = area.width - UNMEASURED_CARD.width / 2;
        // Half of the assumed card would stick out; with a zero size it would only be the margin.
        expect(revealShift([{ x, y: 100 }], home, area).dx).toBe(area.width - REVEAL_MARGIN - (x + UNMEASURED_CARD.width));
        expect(revealShift([{ x: 100, y: area.height - 10 }], home, area).dy).toBe(area.height - REVEAL_MARGIN - (area.height - 10 + UNMEASURED_CARD.height));
    });
});
