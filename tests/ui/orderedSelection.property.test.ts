/** The selection order the canvas keeps when React Flow reports a changed selection. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { orderedSelection } from "../../src/ui/canvas/orderedSelection";

const ids = fc.uniqueArray(fc.constantFrom("n1", "n2", "n3", "n4", "n5"));

describe("orderedSelection", () => {
    it("holds exactly the picked cards, earlier picks first in their old order", () => {
        fc.assert(
            fc.property(ids, ids, (previous, picked) => {
                const result = orderedSelection(previous, picked);
                expect([...result].sort()).toEqual([...picked].sort());
                const kept = previous.filter((id) => picked.includes(id));
                expect(result.slice(0, kept.length)).toEqual(kept);
            }),
        );
    });

    it("makes a card added with Ctrl+click the last one", () => {
        expect(orderedSelection(["n2", "n1"], ["n1", "n2", "n3"])).toEqual(["n2", "n1", "n3"]);
    });
});
