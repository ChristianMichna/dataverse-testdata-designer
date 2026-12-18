/** Links on a tidied canvas never run behind a card: they take a lane above the cards when the straight way is blocked. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addNode, emptyScenario, estimateCardSize, tidyLayout, type PlanEdge, type Scenario } from "../../src/core/plan";
import { routeLink, type Rect } from "../../src/ui/canvas/linkRoute";

const pointsOf = (path: string) => [...path.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));

const plans = fc.integer({ min: 2, max: 10 }).chain((size) =>
    fc.record({
        links: fc.array(fc.record({ from: fc.integer({ min: 1, max: size - 1 }), to: fc.nat(), row: fc.nat({ max: 3 }) }), { minLength: 1, maxLength: 14 }),
        size: fc.constant(size),
    }),
);

describe("routeLink", () => {
    it("keeps every link of a tidied plan clear of the cards that are not its ends", () => {
        fc.assert(
            fc.property(plans, ({ links, size }) => {
                let scenario: Scenario = emptyScenario();
                for (let i = 0; i < size; i++) scenario = addNode(scenario, "t", { x: 0, y: 0 }).scenario;
                const edges: PlanEdge[] = links.map((l, i) => ({
                    id: `e${i}`,
                    from: `n${l.from + 1}`,
                    to: `n${(l.to % l.from) + 1}`,
                    column: `c${i}`,
                    targetTable: "t",
                    mode: "assign",
                }));
                scenario = { ...scenario, edges };
                const positions = tidyLayout(scenario);
                const boxes = new Map<string, Rect>(
                    scenario.nodes.map((n) => {
                        const { width, height } = estimateCardSize(scenario, n);
                        const p = positions[n.id] ?? n.position;
                        return [n.id, { left: p.x, top: p.y, right: p.x + width, bottom: p.y + height }];
                    }),
                );
                for (const [i, e] of edges.entries()) {
                    const from = boxes.get(e.from) as Rect;
                    const to = boxes.get(e.to) as Rect;
                    const row = (links[i]?.row ?? 0) * 22;
                    const route = routeLink(
                        { x: from.left, y: from.top + 40 + row },
                        { x: to.right, y: to.top + 40 },
                        [...boxes].filter(([id]) => id !== e.from && id !== e.to).map(([, b]) => b),
                        i % 3,
                    );
                    const points = pointsOf(route.path);
                    const others = [...boxes].filter(([id]) => id !== e.from && id !== e.to).map(([, b]) => b);
                    for (const [k, b] of points.entries()) {
                        const a = points[k - 1];
                        if (!a) continue;
                        for (const o of others) {
                            const crosses =
                                Math.min(a.x, b.x) < o.right && o.left < Math.max(a.x, b.x) && Math.min(a.y, b.y) < o.bottom && o.top < Math.max(a.y, b.y);
                            expect(crosses).toBe(false);
                        }
                    }
                }
            }),
        );
    });

    it("is a plain step when nothing is in the way, and puts the label in the middle of it", () => {
        const route = routeLink({ x: 400, y: 100 }, { x: 200, y: 40 }, []);
        expect(route.path).toBe("M400 100 L300 100 L300 40 L200 40");
        expect(route).toMatchObject({ labelX: 300, labelY: 70 });
        expect(routeLink({ x: 400, y: 100 }, { x: 200, y: 40 }, [], 0, -8).labelY).toBe(62);
    });

    it("goes above the cards in the way when the straight way would cross one", () => {
        const blocker: Rect = { left: 260, top: 60, right: 340, bottom: 200 };
        const route = routeLink({ x: 600, y: 100 }, { x: 200, y: 100 }, [blocker]);
        const ys = pointsOf(route.path).map((p) => p.y);
        expect(Math.min(...ys)).toBeLessThan(blocker.top);
        expect(route.labelY).toBe(Math.min(...ys));
    });
});
