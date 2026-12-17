/**
 * How the records of a plan relate: how many each card creates and which record of a parent each record points to.
 * The planner (totals), the preview and the run (links) all read it, so what the plan bar counts is what gets created.
 *
 * A card's records are created "for each" record of every parent it multiplies by (its multipliers), `count` times per
 * combination. With one multiplier that is count times the parent's total. With several, every combination of parent
 * records is created, except where the parents share an ancestor card (for example both descend from the same account):
 * then only combinations whose records belong to the same ancestor record exist, so the number is a sum over the
 * consistent combinations, not a plain product. Records of the other lookups are handed out in turn.
 */
import type { PlanEdge, Scenario } from "./model";

/**
 * Most combinations of parent records enumerated for one card whose parents share an ancestor. A plan that would need
 * more is cut off here, so the tool stays responsive; the totals, the preview and the run all use the cut list and
 * agree. Parents that share nothing are multiplied without enumerating and are not limited by this.
 */
export const MAX_COMBINATIONS = 1_000_000;

export interface PlanStructure {
    /** Records per card in the whole run, by node id; a card for an existing record is one. */
    totals: Map<string, number>;
    /** The 1-based number of the record of `edge.to` that record `number` (1-based) of `edge.from` points to. */
    parentNumber(edge: PlanEdge, number: number): number;
}

/** The lookups that multiply the card's records: bound, set to "for each" and pointing to a card that creates records. */
export function multipliersOf(scenario: Scenario, nodeId: string): PlanEdge[] {
    const existing = new Set(scenario.nodes.filter((n) => n.existing).map((n) => n.id));
    return scenario.edges.filter((e) => e.from === nodeId && e.mode === "perParent" && !existing.has(e.to));
}

interface Shape {
    total: number;
    /** Number of the record of `edge.to` that the record points to. */
    link(edge: PlanEdge, number: number): number;
}

/** The cards a card's records descend from through any lookup, itself included; cards for existing records are left out. */
function ancestry(scenario: Scenario): (nodeId: string) => Set<string> {
    const nodes = new Map(scenario.nodes.map((n) => [n.id, n]));
    const known = new Map<string, Set<string>>();
    const ancestorsOf = (nodeId: string): Set<string> => {
        const cached = known.get(nodeId);
        if (cached) return cached;
        const result = new Set<string>(nodes.get(nodeId)?.existing ? [] : [nodeId]);
        known.set(nodeId, result);
        for (const e of scenario.edges) if (e.from === nodeId && nodes.has(e.to)) for (const a of ancestorsOf(e.to)) result.add(a);
        return result;
    };
    return ancestorsOf;
}

/**
 * The cards that at least two of the card's "for each" parents descend from (a parent counts as its own ancestor): where
 * the card's combinations have to agree. Empty when every combination exists.
 */
export function sharedAncestors(scenario: Scenario, nodeId: string): string[] {
    const ancestorsOf = ancestry(scenario);
    const parents = multipliersOf(scenario, nodeId).map((e) => ancestorsOf(e.to));
    return [...new Set(parents.flatMap((a, i) => [...a].filter((card) => parents.some((b, j) => j !== i && b.has(card)))))];
}

const cache = new WeakMap<Scenario, PlanStructure>();

/** The structure of a scenario. Scenarios are never changed in place, so the answer is kept per scenario object. */
export function planStructure(scenario: Scenario): PlanStructure {
    const known = cache.get(scenario);
    if (known) return known;
    const made = build(scenario);
    cache.set(scenario, made);
    return made;
}

function build(scenario: Scenario): PlanStructure {
    const nodes = new Map(scenario.nodes.map((n) => [n.id, n]));
    const outgoing = (nodeId: string) => scenario.edges.filter((e) => e.from === nodeId && nodes.has(e.to));
    const shapes = new Map<string, Shape>();

    const ancestorsOf = ancestry(scenario);

    const shapeOf = (nodeId: string): Shape => {
        const known = shapes.get(nodeId);
        if (known) return known;
        const node = nodes.get(nodeId);
        // An existing record is one record for the cards that point to it, however often it is used; the scale factor leaves it alone.
        const shape: Shape = !node || node.existing ? { total: node ? 1 : 0, link: () => 1 } : cardShape(nodeId, node.count);
        shapes.set(nodeId, shape);
        return shape;
    };

    /** The record of `target` the record `number` points to when the lookup hands the target's records out in turn. */
    const assigned = (edge: PlanEdge, number: number): number => {
        if (nodes.get(edge.to)?.existing) return 1;
        const total = shapeOf(edge.to).total;
        return total === 0 ? 1 : ((number - 1) % total) + 1;
    };

    const cardShape = (nodeId: string, count: number): Shape => {
        const multipliers = multipliersOf(scenario, nodeId);
        if (multipliers.length === 0) return { total: count * (scenario.scale ?? 1), link: assigned };
        const parents = multipliers.map((e) => shapeOf(e.to).total);
        const combos = combinations(multipliers, parents);
        const combo = (number: number) => Math.floor((number - 1) / count);
        return {
            total: count * combos.size,
            link: (edge, number) => {
                const position = multipliers.findIndex((e) => e.id === edge.id);
                return position < 0 ? assigned(edge, number) : combos.at(combo(number), position);
            },
        };
    };

    /** The combinations of parent records, in order; the first parent changes slowest. */
    const combinations = (multipliers: PlanEdge[], totals: number[]): { size: number; at(index: number, position: number): number } => {
        if (multipliers.length === 1) return { size: totals[0] ?? 0, at: (index) => index + 1 };
        const ancestors = multipliers.map((e) => ancestorsOf(e.to));
        const shared = (i: number, j: number) => [...(ancestors[i] ?? [])].filter((a) => ancestors[j]?.has(a));
        const independent = multipliers.every((_, j) => multipliers.every((__, i) => i >= j || shared(i, j).length === 0));
        if (independent) {
            // Every combination exists: the parent's number is a digit of the combination's index.
            const size = totals.reduce((product, t) => product * t, 1);
            const stride = multipliers.map((_, j) => totals.slice(j + 1).reduce((product, t) => product * t, 1));
            return { size, at: (index, position) => (Math.floor(index / (stride[position] ?? 1)) % (totals[position] ?? 1)) + 1 };
        }
        const found = consistentCombinations(multipliers, totals, shared);
        return { size: found.length / multipliers.length, at: (index, position) => found[index * multipliers.length + position] ?? 1 };
    };

    /** Every combination of parent records that agrees on the cards the parents share, found by joining on those cards. */
    const consistentCombinations = (multipliers: PlanEdge[], totals: number[], shared: (i: number, j: number) => string[]): number[] => {
        const k = multipliers.length;
        const wanted = new Set(multipliers.flatMap((_, i) => multipliers.flatMap((__, j) => (i < j ? shared(i, j) : []))));
        const memo = new Map<string, Map<string, number[]>>();
        const reach = (target: string, number: number): Map<string, number[]> => {
            const key = `${target}#${String(number)}`;
            const known = memo.get(key);
            if (known) return known;
            const result = new Map<string, number[]>();
            memo.set(key, result);
            if (wanted.has(target)) result.set(target, [number]);
            for (const e of outgoing(target)) {
                if (nodes.get(e.to)?.existing || ![...ancestorsOf(e.to)].some((a) => wanted.has(a))) continue;
                const parent = shapeOf(target).link(e, number);
                for (const [card, numbers] of reach(e.to, parent)) {
                    const have = result.get(card) ?? [];
                    for (const n of numbers) if (!have.includes(n)) have.push(n);
                    result.set(card, have);
                }
            }
            return result;
        };
        const reachOf = (position: number, number: number) => reach(multipliers[position]?.to ?? "", number);
        const agree = (i: number, a: number, j: number, b: number): boolean => {
            const left = reachOf(i, a);
            const right = reachOf(j, b);
            return shared(i, j).every((card) => (left.get(card) ?? []).some((n) => (right.get(card) ?? []).includes(n)));
        };
        // For a parent that shares a card with an earlier one: its records by the record of that card they descend from.
        const links = Array.from({ length: k }, (_, j) => {
            for (let i = 0; i < j; i++) {
                const card = shared(i, j)[0];
                if (card !== undefined) return { i, card };
            }
            return null;
        });
        const indexes = new Map<number, Map<number, number[]>>();
        const indexOf = (j: number, card: string) => {
            const known = indexes.get(j);
            if (known) return known;
            const byRecord = new Map<number, number[]>();
            for (let n = 1; n <= (totals[j] ?? 0); n++) {
                for (const a of reachOf(j, n).get(card) ?? []) byRecord.set(a, [...(byRecord.get(a) ?? []), n]);
            }
            indexes.set(j, byRecord);
            return byRecord;
        };

        const found: number[] = [];
        const chosen: number[] = [];
        const fill = (j: number): void => {
            if (found.length / k >= MAX_COMBINATIONS) return;
            if (j === k) {
                found.push(...chosen);
                return;
            }
            const link = links[j];
            let candidates: number[];
            if (link) {
                const from = chosen[link.i] ?? 1;
                const byRecord = indexOf(j, link.card);
                const records = reachOf(link.i, from).get(link.card) ?? [];
                candidates = [...new Set(records.flatMap((a) => byRecord.get(a) ?? []))].sort((a, b) => a - b);
            } else {
                candidates = Array.from({ length: totals[j] ?? 0 }, (_, n) => n + 1);
            }
            for (const n of candidates) {
                if (chosen.slice(0, j).some((a, i) => !agree(i, a, j, n))) continue;
                chosen[j] = n;
                fill(j + 1);
                if (found.length / k >= MAX_COMBINATIONS) return;
            }
        };
        fill(0);
        return found;
    };

    const totals = new Map<string, number>();
    for (const node of scenario.nodes) totals.set(node.id, shapeOf(node.id).total);
    return { totals, parentNumber: (edge, number) => shapeOf(edge.from).link(edge, number) };
}
