/** Many-to-many links on the canvas: drawn like lookups, out of the card on the right into the card on the left. */
import { describe, expect, it } from "vitest";
import { associationEdges } from "../../src/ui/canvas/associationEdges";
import type { PlanNode, Scenario } from "../../src/core/plan";

const node = (id: string, x: number, existing = false): PlanNode => ({
    id,
    table: "t",
    alias: null,
    count: 1,
    position: { x, y: 0 },
    fields: {},
    status: null,
    ...(existing ? { existing: { column: "name", value: "x" } } : {}),
});

const scenario = (nodes: PlanNode[], links: Array<[string, string]>): Scenario => ({
    id: "s1",
    name: "s",
    nodes,
    edges: [],
    associations: links.map(([from, to], i) => ({ id: `a${String(i + 1)}`, from, to, relationship: "rel", mode: "all" as const })),
});

const label = () => "rel";
const ends = (s: Scenario) => associationEdges(s, label).map((e) => `${e.source}>${e.target}`);

describe("many-to-many links as canvas edges", () => {
    it("leaves the card on the right and enters the card on the left, whichever side names the link", () => {
        const nodes = [node("n1", 0), node("n2", 400)];
        expect(ends(scenario(nodes, [["n1", "n2"]]))).toEqual(["n2>n1"]);
        expect(ends(scenario(nodes, [["n2", "n1"]]))).toEqual(["n2>n1"]);
    });

    it("lets the other card leave when the one on the right is an existing record, which has no port to leave from", () => {
        expect(ends(scenario([node("n1", 0), node("n2", 400, true)], [["n1", "n2"]]))).toEqual(["n1>n2"]);
    });

    it("draws nothing between two existing records, and nothing for a card that is gone", () => {
        expect(ends(scenario([node("n1", 0, true), node("n2", 400, true)], [["n1", "n2"]]))).toEqual([]);
        expect(ends(scenario([node("n1", 0)], [["n1", "n9"]]))).toEqual([]);
    });

    it("keeps the labels of several links between the same cards apart", () => {
        const edges = associationEdges(
            scenario(
                [node("n1", 0), node("n2", 400)],
                [
                    ["n1", "n2"],
                    ["n1", "n2"],
                ],
            ),
            label,
        );
        const shifts = edges.map((e) => (e.data as { labelShift: number }).labelShift);
        expect(new Set(shifts).size).toBe(2);
    });

    it("gives every link its own edge id, apart from the lookups", () => {
        const ids = associationEdges(scenario([node("n1", 0), node("n2", 400)], [["n1", "n2"]]), label).map((e) => e.id);
        expect(ids).toEqual(["association-a1"]);
    });
});
