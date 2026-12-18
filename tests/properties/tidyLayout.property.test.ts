/** Tidy up: whatever the plan looks like, no card covers another, parents stand left of their children, and the result is stable. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tidyLayout, tidyUp, type CardSizes, type PlanAssociation, type PlanEdge, type PlanNode, type Position, type Scenario } from "../../src/core/plan";
import { estimateCardSize } from "../../src/core/plan";

interface Case {
    scenario: Scenario;
    sizes: CardSizes | undefined;
    picked: string[];
}

const caseArb: fc.Arbitrary<Case> = fc.integer({ min: 1, max: 12 }).chain((size) =>
    fc
        .record({
            // Links only go from a later card to an earlier one, so every generated plan is free of cycles.
            edges: fc.array(fc.record({ from: fc.integer({ min: 1, max: Math.max(1, size - 1) }), to: fc.nat() }), { maxLength: size > 1 ? 18 : 0 }),
            associations: fc.array(fc.record({ low: fc.nat({ max: size - 1 }), high: fc.nat({ max: size - 1 }) }), { maxLength: 4 }),
            positions: fc.array(fc.record({ x: fc.integer({ min: -500, max: 1500 }), y: fc.integer({ min: -500, max: 1500 }) }), {
                minLength: size,
                maxLength: size,
            }),
            fields: fc.array(fc.nat({ max: 6 }), { minLength: size, maxLength: size }),
            measured: fc.option(
                fc.array(fc.record({ width: fc.integer({ min: 180, max: 320 }), height: fc.integer({ min: 60, max: 420 }) }), {
                    minLength: size,
                    maxLength: size,
                }),
                { nil: undefined },
            ),
            picked: fc.array(fc.nat({ max: size - 1 }), { maxLength: size }),
        })
        .map(({ edges, associations, positions, fields, measured, picked }) => {
            const nodes: PlanNode[] = positions.map((position, i) => ({
                id: `n${i + 1}`,
                table: "t",
                alias: null,
                count: 1,
                position,
                fields: Object.fromEntries(Array.from({ length: fields[i] ?? 0 }, (_, f) => [`c${f}`, { kind: "generated" as const }])),
                status: null,
            }));
            const planEdges: PlanEdge[] = edges.map((e, i) => ({
                id: `e${i + 1}`,
                from: `n${e.from + 1}`,
                to: `n${(e.to % e.from) + 1}`,
                column: `l${i}`,
                targetTable: "t",
                mode: "assign",
            }));
            const planAssociations: PlanAssociation[] = associations
                .filter((a) => a.low !== a.high)
                .map((a, i) => ({
                    id: `a${i + 1}`,
                    from: `n${Math.min(a.low, a.high) + 1}`,
                    to: `n${Math.max(a.low, a.high) + 1}`,
                    relationship: "r",
                    mode: "all",
                }));
            const scenario: Scenario = { id: "s1", name: "S", nodes, edges: planEdges, associations: planAssociations };
            const sizes = measured && Object.fromEntries(measured.map((m, i) => [`n${i + 1}`, m]));
            return { scenario, sizes, picked: [...new Set(picked)].map((i) => `n${i + 1}`) };
        }),
);

const sizeOf = (scenario: Scenario, sizes: CardSizes | undefined, id: string) => {
    const node = scenario.nodes.find((n) => n.id === id) as PlanNode;
    return { ...estimateCardSize(scenario, node), ...sizes?.[id] };
};

const box = (scenario: Scenario, sizes: CardSizes | undefined, positions: Record<string, Position>, id: string) => {
    const { width, height } = sizeOf(scenario, sizes, id);
    const p = positions[id] as Position;
    return { left: p.x, top: p.y, right: p.x + width, bottom: p.y + height };
};

const intersect = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const positionsOf = (scenario: Scenario) => Object.fromEntries(scenario.nodes.map((n) => [n.id, n.position]));

describe("tidyLayout properties", () => {
    it("never lets two cards overlap", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes }) => {
                const positions = tidyLayout(scenario, { sizes });
                const ids = scenario.nodes.map((n) => n.id);
                for (const [i, a] of ids.entries())
                    for (const b of ids.slice(i + 1)) expect(intersect(box(scenario, sizes, positions, a), box(scenario, sizes, positions, b))).toBe(false);
            }),
        );
    });

    it("puts every parent left of its children, for lookups and many-to-many links alike", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes }) => {
                const positions = tidyLayout(scenario, { sizes });
                const pairs = [...scenario.edges.map((e) => [e.to, e.from] as const), ...(scenario.associations ?? []).map((a) => [a.from, a.to] as const)];
                for (const [parent, child] of pairs) {
                    expect((positions[child] as Position).x).toBeGreaterThanOrEqual(box(scenario, sizes, positions, parent).right);
                }
            }),
        );
    });

    it("keeps the cards without any link in a band below the linked ones", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes }) => {
                const positions = tidyLayout(scenario, { sizes });
                const linked = new Set([...scenario.edges.flatMap((e) => [e.from, e.to]), ...(scenario.associations ?? []).flatMap((a) => [a.from, a.to])]);
                const loose = scenario.nodes.filter((n) => !linked.has(n.id)).map((n) => n.id);
                const chain = scenario.nodes.filter((n) => linked.has(n.id)).map((n) => n.id);
                if (loose.length === 0 || chain.length === 0) return;
                const bottom = Math.max(...chain.map((id) => box(scenario, sizes, positions, id).bottom));
                for (const id of loose) expect((positions[id] as Position).y).toBeGreaterThanOrEqual(bottom);
            }),
        );
    });

    it("is deterministic and does not depend on where the cards stood", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes }) => {
                const shifted: Scenario = {
                    ...scenario,
                    nodes: scenario.nodes.map((n, i) => ({ ...n, position: { x: n.position.x + i * 7, y: n.position.y } })),
                };
                const first = tidyLayout(scenario, { sizes });
                expect(tidyLayout(scenario, { sizes })).toEqual(first);
                // Only the top left corner of the group is kept, so a plan moved as a whole is tidied the same, moved.
                const all = scenario.nodes.map((n) => n.position);
                const corner = { x: Math.min(...all.map((p) => p.x)), y: Math.min(...all.map((p) => p.y)) };
                const moved: Scenario = {
                    ...shifted,
                    nodes: scenario.nodes.map((n) => ({
                        ...n,
                        position: { x: corner.x + (n.position.x - corner.x) * 2, y: corner.y + (n.position.y - corner.y) * 3 },
                    })),
                };
                expect(tidyLayout(moved, { sizes })).toEqual(first);
            }),
        );
    });

    it("is idempotent: tidying a tidied plan changes nothing", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes }) => {
                const once = tidyUp(scenario, { sizes });
                expect(tidyUp(once, { sizes })).toEqual(once);
            }),
        );
    });

    it("keeps the top left corner of the group where it was", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes }) => {
                const positions = Object.values(tidyLayout(scenario, { sizes }));
                const before = scenario.nodes.map((n) => n.position);
                expect(Math.min(...positions.map((p) => p.x))).toBe(Math.min(...before.map((p) => p.x)));
                expect(Math.min(...positions.map((p) => p.y))).toBe(Math.min(...before.map((p) => p.y)));
            }),
        );
    });

    it("arranges a selection among itself, leaves the other cards alone and stays clear of them", () => {
        fc.assert(
            fc.property(caseArb, ({ scenario, sizes, picked }) => {
                const result = tidyUp(scenario, { sizes, only: picked });
                const after = positionsOf(result);
                for (const n of scenario.nodes) if (!picked.includes(n.id)) expect(after[n.id]).toEqual(n.position);
                for (const id of picked)
                    for (const other of scenario.nodes.filter((n) => !picked.includes(n.id))) {
                        expect(intersect(box(result, sizes, after, id), box(result, sizes, after, other.id))).toBe(false);
                    }
                expect(tidyUp(result, { sizes, only: picked })).toEqual(result);
            }),
        );
    });
});
