/** Pasting any part of any valid plan leaves a valid plan: no cycle, no card with two per-parent links. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { brokenPlanRule, copyCards, pasteCards, recordTotals, type PlanEdge, type Scenario } from "../../src/core/plan";

const scenarioArb = fc.integer({ min: 2, max: 10 }).chain((size) =>
    fc
        .record({
            links: fc.array(fc.record({ from: fc.integer({ min: 1, max: size - 1 }), to: fc.nat() }), { maxLength: 16 }),
            picked: fc.array(fc.integer({ min: 0, max: size - 1 }), { minLength: 1, maxLength: size }),
        })
        .map(({ links, picked }) => {
            const edges: PlanEdge[] = [];
            for (const [i, link] of links.entries()) {
                const hasPerParent = edges.some((e) => e.from === `n${link.from + 1}` && e.mode === "perParent");
                edges.push({
                    id: `e${i + 1}`,
                    from: `n${link.from + 1}`,
                    to: `n${(link.to % link.from) + 1}`,
                    column: `lookup${i}`,
                    targetTable: "t",
                    // Like the commands, the first link of a card decides its count per parent; the others assign.
                    mode: hasPerParent ? "assign" : "perParent",
                });
            }
            const nodes = Array.from({ length: size }, (_, i) => ({
                id: `n${i + 1}`,
                table: "t",
                alias: null,
                count: 2,
                position: { x: i * 10, y: 0 },
                fields: {},
                status: null,
            }));
            const scenario: Scenario = { id: "s1", name: "S", nodes, edges };
            return { scenario, ids: [...new Set(picked)].map((i) => `n${i + 1}`) };
        }),
);

describe("pasteCards properties", () => {
    it("keeps the plan valid and adds exactly the copied cards", () => {
        fc.assert(
            fc.property(scenarioArb, ({ scenario, ids }) => {
                expect(brokenPlanRule(scenario)).toBeNull();
                const pasted = pasteCards(scenario, copyCards(scenario, ids), { x: 5, y: 5 });
                expect(brokenPlanRule(pasted.scenario)).toBeNull();
                expect(pasted.scenario.nodes).toHaveLength(scenario.nodes.length + ids.length);
                expect(new Set(pasted.scenario.nodes.map((n) => n.id)).size).toBe(pasted.scenario.nodes.length);
                // The original cards create the same records as before.
                const before = recordTotals(scenario);
                const after = recordTotals(pasted.scenario);
                for (const [id, total] of before) expect(after.get(id)).toBe(total);
            }),
        );
    });
});
