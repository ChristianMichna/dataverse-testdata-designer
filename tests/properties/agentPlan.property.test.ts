/** Whatever an AI sends as a plan, reading it never throws; a valid plan always gets a layout that reads left to right. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readAgentPlan } from "../../src/core/agent";

/** Valid plans: edges only from a later card to an earlier one, one lookup column per edge, no positions given. */
const validPlanArb = fc.integer({ min: 1, max: 10 }).chain((size) =>
    fc
        .record({
            counts: fc.array(fc.integer({ min: 1, max: 20 }), { minLength: size, maxLength: size }),
            links: fc.array(fc.record({ from: fc.integer({ min: 1, max: Math.max(1, size - 1) }), to: fc.nat() }), { maxLength: 15 }),
        })
        .map(({ counts, links }) => ({
            nodes: counts.map((count) => ({ table: "contact", count })),
            edges:
                size < 2
                    ? []
                    : links.map((link, i) => ({
                          from: `n${String(link.from + 1)}`,
                          to: `n${String((link.to % link.from) + 1)}`,
                          column: `lookup${String(i)}`,
                      })),
        })),
);

describe("readAgentPlan properties", () => {
    it("never throws on arbitrary JSON", () => {
        fc.assert(fc.property(fc.jsonValue(), (input) => typeof readAgentPlan(input).ok === "boolean"));
    });

    it("accepts every valid plan and places each card right of the cards it points to, without two cards on one spot", () => {
        fc.assert(
            fc.property(validPlanArb, (input) => {
                const result = readAgentPlan(input);
                expect(result.ok).toBe(true);
                if (!result.ok) return;
                const { nodes, edges } = result.scenario;
                const at = (id: string) => nodes.find((n) => n.id === id)?.position ?? { x: NaN, y: NaN };
                for (const edge of edges) expect(at(edge.from).x).toBeGreaterThan(at(edge.to).x);
                expect(new Set(nodes.map((n) => `${String(n.position.x)}/${String(n.position.y)}`)).size).toBe(nodes.length);
            }),
        );
    });
});
