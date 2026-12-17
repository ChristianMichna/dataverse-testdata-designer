/**
 * The canvas redraws a card only when its node object is replaced, so which objects survive a rebuild of the
 * node list is what keeps dragging one card from redrawing all the others.
 */
import { describe, expect, it } from "vitest";
import { createStableNodes, sameCardState } from "../../src/ui/canvas/stableNodes";

const entry = (id: string, ...inputs: unknown[]) => ({ id, inputs, make: () => ({ id, inputs }) });

describe("stable nodes", () => {
    it("keeps the object of every card whose inputs did not change and replaces the others", () => {
        const stable = createStableNodes<{ id: string; inputs: unknown[] }>();
        const position = { x: 1, y: 2 };
        const [a1, b1] = stable([entry("a", position), entry("b", 1)]);
        const [a2, b2] = stable([entry("a", position), entry("b", 2)]);
        expect(a2).toBe(a1);
        expect(b2).not.toBe(b1);
    });

    it("builds a card from scratch after it was gone for one rebuild", () => {
        const stable = createStableNodes<{ id: string; inputs: unknown[] }>();
        const [first] = stable([entry("a", 1)]);
        stable([]);
        const [again] = stable([entry("a", 1)]);
        expect(again).not.toBe(first);
    });

    it("compares the measured size and the drag position by value", () => {
        const before = { measured: { width: 280, height: 200 }, dragging: true, position: { x: 5, y: 6 } };
        expect(sameCardState(before, { measured: { width: 280, height: 200 }, dragging: true, position: { x: 5, y: 6 } })).toBe(true);
        expect(sameCardState(before, { ...before, position: { x: 6, y: 6 } })).toBe(false);
        expect(sameCardState(before, { measured: before.measured })).toBe(false);
        expect(sameCardState(undefined, before)).toBe(false);
    });
});
