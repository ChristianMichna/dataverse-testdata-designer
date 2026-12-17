/** Space kept between a card that was panned into view and the edge of the canvas, in pixels. */
export const REVEAL_MARGIN = 24;

/**
 * The size assumed for a card React Flow has not measured yet. A card that was just added has no `measured` size
 * until the first layout pass reported it, and the plan changes before that; a typical card size still brings it into view.
 */
export const UNMEASURED_CARD = { width: 240, height: 120 };

/** A card in flow coordinates; the size is missing while React Flow has not measured the card. */
export interface RevealCard {
    x: number;
    y: number;
    width?: number;
    height?: number;
}

/** The smallest shift along one axis that brings [low, high] inside [margin, size - margin]; the low edge wins when the span is too big. */
function shiftAxis(low: number, high: number, size: number): number {
    if (low < REVEAL_MARGIN) return REVEAL_MARGIN - low;
    if (high > size - REVEAL_MARGIN) return Math.max(size - REVEAL_MARGIN - high, REVEAL_MARGIN - low);
    return 0;
}

/**
 * How far the view has to move (in screen pixels) so that all of `cards` are visible with some margin, given the
 * viewport (pan and zoom) and the size of the canvas. Zero on an axis when the cards are in view already.
 */
export function revealShift(
    cards: readonly RevealCard[],
    viewport: { x: number; y: number; zoom: number },
    area: { width: number; height: number },
): { dx: number; dy: number } {
    if (cards.length === 0) return { dx: 0, dy: 0 };
    const { x, y, zoom } = viewport;
    const boxes = cards.map((c) => {
        const left = c.x * zoom + x;
        const top = c.y * zoom + y;
        return { left, top, right: left + (c.width ?? UNMEASURED_CARD.width) * zoom, bottom: top + (c.height ?? UNMEASURED_CARD.height) * zoom };
    });
    const left = Math.min(...boxes.map((b) => b.left));
    const top = Math.min(...boxes.map((b) => b.top));
    const right = Math.max(...boxes.map((b) => b.right));
    const bottom = Math.max(...boxes.map((b) => b.bottom));
    return { dx: shiftAxis(left, right, area.width), dy: shiftAxis(top, bottom, area.height) };
}
