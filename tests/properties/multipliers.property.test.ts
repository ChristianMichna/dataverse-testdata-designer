/**
 * A card created for each of several parents: the totals the plan reports are the rows the preview generates, and the rows are
 * exactly the combinations of parent records that agree on the ancestors they share. The oracle works from the generated
 * rows only (it follows their lookups), not from the plan's own bookkeeping.
 */
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { previewRun, type PreviewRecord } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { brokenPlanRule, multipliersOf, recordTotals, totalRecords, type PlanEdge, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    // Every card is a "t"; its columns only matter for the generated values.
    tables.t = await loadTableDetail(createFakeDataverseClient(), "contact");
});

/** Plans whose edges point to earlier cards, with any mix of "for each" and "spread" lookups, several of each per card. */
const scenarioArb = fc.integer({ min: 2, max: 6 }).chain((size) =>
    fc
        .record({
            counts: fc.array(fc.integer({ min: 1, max: 3 }), { minLength: size, maxLength: size }),
            scale: fc.integer({ min: 1, max: 2 }),
            links: fc.array(fc.record({ from: fc.integer({ min: 1, max: size - 1 }), to: fc.nat(), perParent: fc.boolean() }), { maxLength: 10 }),
        })
        .map(({ counts, scale, links }): Scenario => {
            const edges: PlanEdge[] = links.map((link, i) => ({
                id: `e${i + 1}`,
                from: `n${link.from + 1}`,
                to: `n${(link.to % link.from) + 1}`,
                column: `lookup${i}`,
                targetTable: "t",
                mode: link.perParent ? "perParent" : "assign",
            }));
            const nodes = counts.map((count, i) => ({ id: `n${i + 1}`, table: "t", alias: null, count, position: { x: 0, y: 0 }, fields: {}, status: null }));
            return { id: "s1", name: "S", nodes, edges, ...(scale > 1 ? { scale } : {}) };
        }),
);

const key = (nodeId: string, number: number) => `${nodeId}#${String(number)}`;

/** Every record (as "node#number") a record descends from through the links the preview generated, itself included. */
function descent(records: readonly PreviewRecord[]): (nodeId: string, number: number) => Map<string, Set<number>> {
    const byKey = new Map(records.map((r) => [key(r.nodeId, r.number), r]));
    const memo = new Map<string, Map<string, Set<number>>>();
    const of = (nodeId: string, number: number): Map<string, Set<number>> => {
        const known = memo.get(key(nodeId, number));
        if (known) return known;
        const result = new Map<string, Set<number>>([[nodeId, new Set([number])]]);
        memo.set(key(nodeId, number), result);
        for (const link of Object.values(byKey.get(key(nodeId, number))?.links ?? {})) {
            for (const [card, numbers] of of(link.nodeId, link.number)) {
                const have = result.get(card) ?? new Set<number>();
                for (const n of numbers) have.add(n);
                result.set(card, have);
            }
        }
        return result;
    };
    return of;
}

const overlap = (a: Set<number>, b: Set<number>) => [...a].some((n) => b.has(n));

describe("cards created for each of several parents", () => {
    it("create exactly the consistent combinations of the parents' records, count times each, in order", () => {
        fc.assert(
            fc.property(scenarioArb, (scenario) => {
                fc.pre(totalRecords(scenario) <= 300);
                const { records } = previewRun(scenario, tables, { seed: 1, now: new Date("2026-12-16T09:00:00Z") });
                const totals = recordTotals(scenario);
                const reach = descent(records);
                const recordsOf = (nodeId: string) => records.filter((r) => r.nodeId === nodeId);

                for (const node of scenario.nodes) {
                    // What the plan says is what the preview generates.
                    expect(recordsOf(node.id)).toHaveLength(totals.get(node.id) ?? -1);
                    const edges = multipliersOf(scenario, node.id);
                    if (edges.length === 0) continue;

                    // The combinations that should exist, found by brute force over the generated parent records.
                    const parents = edges.map((e) => recordsOf(e.to).map((r) => r.number));
                    let expected: number[][] = [[]];
                    for (const [position, numbers] of parents.entries()) {
                        expected = expected.flatMap((chosen) =>
                            numbers
                                .filter((n) => chosen.every((c, i) => agree(reach, edges[i] as PlanEdge, c, edges[position] as PlanEdge, n)))
                                .map((n) => [...chosen, n]),
                        );
                    }
                    const made = recordsOf(node.id).map((r) => edges.map((e) => r.links[e.column]?.number ?? 0));
                    const chunks = Array.from({ length: made.length / node.count }, (_, i) => made.slice(i * node.count, (i + 1) * node.count));
                    // Every combination once per `count` consecutive records, in the order of the parents' numbers.
                    expect(chunks.every((chunk) => chunk.every((c) => c.join() === chunk[0]?.join()))).toBe(true);
                    expect(chunks.map((chunk) => chunk[0])).toEqual(expected);
                }
            }),
        );
    });

    it("never end up empty while every parent has records: the first record of every card descends from the first of each ancestor", () => {
        // So a card is only ever empty because a parent is, and a plan needs no warning for "no combination belongs together".
        fc.assert(
            fc.property(scenarioArb, (scenario) => {
                const totals = recordTotals(scenario);
                for (const node of scenario.nodes) {
                    const edges = multipliersOf(scenario, node.id);
                    if (edges.every((e) => (totals.get(e.to) ?? 0) > 0)) expect(totals.get(node.id)).toBeGreaterThan(0);
                }
            }),
            { numRuns: 500 },
        );
    });

    it("keep the plan valid and every record's lookup inside the records that exist", () => {
        fc.assert(
            fc.property(scenarioArb, (scenario) => {
                fc.pre(totalRecords(scenario) <= 300);
                expect(brokenPlanRule(scenario)).toBeNull();
                const { records } = previewRun(scenario, tables, { seed: 1, now: new Date("2026-12-16T09:00:00Z") });
                const totals = recordTotals(scenario);
                for (const record of records) {
                    for (const link of Object.values(record.links)) {
                        const parentTotal = totals.get(link.nodeId) ?? 0;
                        // A parent without records (no consistent combination) is the only reason a link has nothing to point to.
                        if (parentTotal > 0) expect(link.number).toBeGreaterThanOrEqual(1);
                        if (parentTotal > 0) expect(link.number).toBeLessThanOrEqual(parentTotal);
                    }
                }
            }),
        );
    });
});

/** Two parent records agree when, for every card both descend from, they share a record of it. */
function agree(reach: ReturnType<typeof descent>, left: PlanEdge, a: number, right: PlanEdge, b: number): boolean {
    const x = reach(left.to, a);
    const y = reach(right.to, b);
    return [...x].every(([card, numbers]) => !y.has(card) || overlap(numbers, y.get(card) as Set<number>));
}
