/** Invariants of the execution plan over thousands of generated acyclic plans. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildPlan, type PlanEdge, type Scenario } from "../../src/core/plan";

/** Plans whose edges only point to earlier nodes, so they are acyclic like every plan the commands allow. */
const scenarioArb = fc.integer({ min: 2, max: 12 }).chain((size) =>
    fc
        .record({
            counts: fc.array(fc.integer({ min: 1, max: 5 }), { minLength: size, maxLength: size }),
            links: fc.array(fc.record({ from: fc.integer({ min: 1, max: size - 1 }), to: fc.nat(), perParent: fc.boolean() }), { maxLength: 20 }),
        })
        .map(({ counts, links }): Scenario => {
            const edges: PlanEdge[] = [];
            for (const [i, link] of links.entries()) {
                const from = link.from;
                const to = link.to % from;
                const hasPerParent = edges.some((e) => e.from === `n${from + 1}` && e.mode === "perParent");
                edges.push({
                    id: `e${i + 1}`,
                    from: `n${from + 1}`,
                    to: `n${to + 1}`,
                    column: `lookup${i}`,
                    targetTable: "t",
                    mode: link.perParent && !hasPerParent ? "perParent" : "assign",
                });
            }
            const nodes = counts.map((count, i) => ({ id: `n${i + 1}`, table: "t", alias: null, count, position: { x: 0, y: 0 }, fields: {}, status: null }));
            return { id: "s1", name: "S", nodes, edges };
        }),
);

describe("buildPlan properties", () => {
    it("lists every card once and creates parents in earlier levels", () => {
        fc.assert(
            fc.property(scenarioArb, (scenario) => {
                const levels = buildPlan(scenario);
                const levelOf = new Map(levels.flatMap((steps, i) => steps.map((s) => [s.nodeId, i] as const)));
                expect([...levelOf.keys()].sort()).toEqual(scenario.nodes.map((n) => n.id).sort());
                for (const edge of scenario.edges) expect(levelOf.get(edge.to)).toBeLessThan(levelOf.get(edge.from) ?? -1);
                expect(levels.every((steps) => steps.length > 0)).toBe(true);
            }),
        );
    });

    it("multiplies a card's count by its per-parent total", () => {
        fc.assert(
            fc.property(scenarioArb, (scenario) => {
                const total = new Map(buildPlan(scenario).flatMap((steps) => steps.map((s) => [s.nodeId, s.total] as const)));
                for (const node of scenario.nodes) {
                    const perParent = scenario.edges.find((e) => e.from === node.id && e.mode === "perParent");
                    expect(total.get(node.id)).toBe(perParent ? node.count * (total.get(perParent.to) ?? 0) : node.count);
                }
            }),
        );
    });
});
