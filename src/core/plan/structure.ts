/**
 * How the records of a plan relate: how many each card creates and which record of a parent each record points to.
 * The planner (totals), the preview and the run (links) all read it, so what the plan bar counts is what gets created.
 *
 * A card's records are created "for each" record of every parent it multiplies by (its multipliers), `count` times per
 * combination. With one multiplier that is count times the parent's total. With several, every combination of parent
 * records is created, except where the parents share an ancestor card (for example both descend from the same account):
 * then only combinations whose records belong to the same ancestor record exist, so the number is a sum over the
 * consistent combinations, not a plain product. Records of the other lookups are handed out in turn.
 *
 * Counting those combinations is cut off as soon as the card is over MAX_RECORDS_PER_CARD: such a card is blocked from
 * running anyway, so its exact number is not worth the time. A cut total is only a lower bound and is flagged in
 * `truncated`; callers say "more than" instead of the number.
 */
import { setMultipliers } from "./commands";
import type { ExistingPool, PlanEdge, PlanNode, Scenario } from "./model";

/**
 * Most records one card may create in a run (a limit per card on purpose: it stops the multiplication). Counts multiply along per-parent lookups, so a few
 * harmless-looking cards can add up to millions; Dataverse's request limits make a run that big
 * pointless, and generating it would exhaust the memory of the tool.
 */
export const MAX_RECORDS_PER_CARD = 10_000;

/** The fewest combinations that put a card with `count` records per combination over MAX_RECORDS_PER_CARD; counting stops there. */
function combinationLimit(count: number): number {
    return Math.floor(MAX_RECORDS_PER_CARD / Math.max(1, count)) + 1;
}

export interface PlanStructure {
    /** Records per card in the whole run, by node id; a card for an existing record is one. A card in `truncated` has at least this many. */
    totals: Map<string, number>;
    /** The cards whose total is cut off (see above): their real number is higher than the one in `totals`, and over MAX_RECORDS_PER_CARD. */
    truncated: ReadonlySet<string>;
    /** The 1-based number of the record of `edge.to` that record `number` (1-based) of `edge.from` points to. */
    parentNumber(edge: PlanEdge, number: number, seed?: number): number;
}

/** The lookups that multiply the card's records: bound, set to "for each" and pointing to a card that creates records. */
export function multipliersOf(scenario: Scenario, nodeId: string): PlanEdge[] {
    const existing = new Set(scenario.nodes.filter((n) => n.existing).map((n) => n.id));
    return scenario.edges.filter((e) => e.from === nodeId && e.mode === "perParent" && !existing.has(e.to));
}

/** What the structure knows of a card: its records in total and how a record finds the record of a parent it points to. */
interface Shape {
    total: number;
    truncated: boolean;
    /** Number of the record of `edge.to` that the record points to; `seed` decides a pool that is drawn by chance. */
    link(edge: PlanEdge, number: number, seed: number): number;
}

/** What the cards of a scenario are, read once per structure. */
interface Graph {
    nodes: ReadonlyMap<string, PlanNode>;
    scenario: Scenario;
    /** The cards a card's records descend from through any lookup, itself included; cards for existing records are left out. */
    ancestorsOf(nodeId: string): Set<string>;
    shapeOf(nodeId: string): Shape;
}

function ancestry(scenario: Scenario, nodes: ReadonlyMap<string, PlanNode>): (nodeId: string) => Set<string> {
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

/** The cards two parents both descend from: where a combination of their records has to agree. */
function commonCards(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
    return [...a].filter((card) => b.has(card));
}

/**
 * The cards that at least two of the card's "for each" parents descend from (a parent counts as its own ancestor): where
 * the card's combinations have to agree. Empty when every combination exists.
 */
export function sharedAncestors(scenario: Scenario, nodeId: string): string[] {
    const ancestorsOf = ancestry(scenario, new Map(scenario.nodes.map((n) => [n.id, n])));
    const parents = multipliersOf(scenario, nodeId).map((e) => ancestorsOf(e.to));
    return [...new Set(parents.flatMap((a, i) => parents.slice(i + 1).flatMap((b) => commonCards(a, b))))];
}

/**
 * What switching the card's bound lookups to cards that create records (ticked or not) would make of its records: for
 * each such lookup the card's total, and whether that total is cut off, if only that lookup's choice were flipped.
 */
export function multiplierOptions(scenario: Scenario, nodeId: string): Array<{ edge: PlanEdge; checked: boolean; total: number | null; truncated: boolean }> {
    const existing = new Set(scenario.nodes.filter((n) => n.existing).map((n) => n.id));
    const chosen = multipliersOf(scenario, nodeId);
    return scenario.edges
        .filter((e) => e.from === nodeId && !existing.has(e.to))
        .map((edge) => {
            const checked = chosen.some((e) => e.column === edge.column);
            const next = (checked ? chosen.filter((e) => e.column !== edge.column) : [...chosen, edge]).map((e) => e.column);
            const result = setMultipliers(scenario, nodeId, next);
            if (!result.ok) return { edge, checked, total: null, truncated: false };
            const structure = planStructure(result.scenario);
            return { edge, checked, total: structure.totals.get(nodeId) ?? 0, truncated: structure.truncated.has(nodeId) };
        });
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
    const shapes = new Map<string, Shape>();
    const graph: Graph = {
        nodes,
        scenario,
        ancestorsOf: ancestry(scenario, nodes),
        shapeOf: (nodeId) => {
            const known = shapes.get(nodeId);
            if (known) return known;
            const node = nodes.get(nodeId);
            // An existing record is one record for the cards that point to it, however often it is used; the scale factor leaves it alone.
            const shape: Shape = !node || node.existing ? { total: node ? 1 : 0, truncated: false, link: () => 1 } : cardShape(graph, node);
            shapes.set(nodeId, shape);
            return shape;
        },
    };
    const totals = new Map<string, number>();
    const truncated = new Set<string>();
    for (const node of scenario.nodes) {
        const shape = graph.shapeOf(node.id);
        totals.set(node.id, shape.total);
        if (shape.truncated) truncated.add(node.id);
    }
    return { totals, truncated, parentNumber: (edge, number, seed = 0) => graph.shapeOf(edge.from).link(edge, number, seed) };
}

/** A whole number from 0 to 2^32 - 1 that mixes its inputs well: the same inputs give the same number, near ones do not give near ones. */
function mix(...parts: number[]): number {
    let hash = 0x811c9dc5;
    for (const part of parts) {
        hash = Math.imul(hash ^ part, 0x01000193);
        hash ^= hash >>> 15;
        hash = Math.imul(hash, 0x2c1b3c6d);
        hash ^= hash >>> 12;
    }
    return hash >>> 0;
}

/** Which record of a pool the record `number` of a card gets: in turn, or by chance that is the same for the same seed and plan. */
function poolNumber(pool: ExistingPool, edge: PlanEdge, number: number, seed: number): number {
    if (pool.order === "turn") return ((number - 1) % pool.size) + 1;
    let idHash = 0;
    for (let i = 0; i < edge.id.length; i++) idHash = Math.imul(idHash ^ edge.id.charCodeAt(i), 0x01000193);
    return (mix(seed, number, idHash >>> 0) % pool.size) + 1;
}

/** The record of `target` the record `number` points to when the lookup hands the target's records out in turn. */
function assigned(graph: Graph, edge: PlanEdge, number: number, seed: number): number {
    const existing = graph.nodes.get(edge.to)?.existing;
    if (existing) return existing.pool ? poolNumber(existing.pool, edge, number, seed) : 1;
    const total = graph.shapeOf(edge.to).total;
    return total === 0 ? 1 : ((number - 1) % total) + 1;
}

function cardShape(graph: Graph, node: PlanNode): Shape {
    const { count } = node;
    const multipliers = multipliersOf(graph.scenario, node.id);
    if (multipliers.length === 0)
        return { total: count * (graph.scenario.scale ?? 1), truncated: false, link: (edge, number, seed) => assigned(graph, edge, number, seed) };
    const parents = multipliers.map((e) => graph.shapeOf(e.to));
    const combos = combinations(graph, multipliers, parents, combinationLimit(count));
    const total = count * combos.size;
    return {
        total,
        // A total of nothing is exact even when a parent is cut off: the card creates no records either way.
        truncated: total > 0 && (combos.truncated || parents.some((p) => p.truncated)),
        link: (edge, number, seed) => {
            const position = multipliers.findIndex((e) => e.id === edge.id);
            return position < 0 ? assigned(graph, edge, number, seed) : combos.at(Math.floor((number - 1) / count), position);
        },
    };
}

interface Combinations {
    size: number;
    /** More combinations exist than `size` says (counting stopped, see the file's header). */
    truncated: boolean;
    /** The number of the record of the parent at `position` (0-based) in the combination `index` (0-based); numbers are 1-based. */
    at(index: number, position: number): number;
}

/** The combinations of parent records, in order; the first parent changes slowest. At most `limit` of them are counted. */
function combinations(graph: Graph, multipliers: PlanEdge[], parents: Shape[], limit: number): Combinations {
    const totals = parents.map((p) => p.total);
    if (multipliers.length === 1) return { size: totals[0] ?? 0, truncated: false, at: (index) => index + 1 };
    const ancestors = multipliers.map((e) => graph.ancestorsOf(e.to));
    const shared = (i: number, j: number) => commonCards(ancestors[i] ?? new Set(), ancestors[j] ?? new Set());
    const independent = multipliers.every((_, j) => multipliers.every((__, i) => i >= j || shared(i, j).length === 0));
    if (independent) {
        // Every combination exists: the parent's number is a digit of the combination's index.
        const size = totals.reduce((product, t) => product * t, 1);
        const stride = multipliers.map((_, j) => totals.slice(j + 1).reduce((product, t) => product * t, 1));
        return { size, truncated: false, at: (index, position) => (Math.floor(index / (stride[position] ?? 1)) % (totals[position] ?? 1)) + 1 };
    }
    // A parent that is over the limit on its own blocks the run; counting what agrees inside it would only take time.
    if (totals.some((t) => t > MAX_RECORDS_PER_CARD)) {
        return { size: limit, truncated: true, at: (index, position) => (index % (totals[position] || 1)) + 1 };
    }
    const found = consistentCombinations(graph, multipliers, totals, shared, limit);
    return {
        size: found.numbers.length / multipliers.length,
        truncated: found.truncated,
        at: (index, position) => found.numbers[index * multipliers.length + position] ?? 1,
    };
}

/** For a card (by number of its record): the numbers of the records of each wanted ancestor card it descends from. */
type Reach = (target: string, number: number) => Map<string, number[]>;

function reacher(graph: Graph, wanted: ReadonlySet<string>): Reach {
    const memo = new Map<string, Map<string, number[]>>();
    const reach: Reach = (target, number) => {
        const key = `${target}#${String(number)}`;
        const known = memo.get(key);
        if (known) return known;
        const result = new Map<string, number[]>();
        memo.set(key, result);
        if (wanted.has(target)) result.set(target, [number]);
        for (const e of graph.scenario.edges) {
            if (e.from !== target || !graph.nodes.has(e.to) || graph.nodes.get(e.to)?.existing) continue;
            if (![...graph.ancestorsOf(e.to)].some((a) => wanted.has(a))) continue;
            // Cards for existing records are skipped above, so the seed that draws a pool is not needed here.
            const parent = graph.shapeOf(target).link(e, number, 0);
            for (const [card, numbers] of reach(e.to, parent)) {
                const have = result.get(card) ?? [];
                for (const n of numbers) if (!have.includes(n)) have.push(n);
                result.set(card, have);
            }
        }
        return result;
    };
    return reach;
}

/**
 * Every combination of parent records (flat, `multipliers.length` numbers each) that agrees on the cards the parents
 * share, found by joining on those cards. Stops at `limit` combinations and says so.
 */
function consistentCombinations(
    graph: Graph,
    multipliers: PlanEdge[],
    totals: number[],
    shared: (i: number, j: number) => string[],
    limit: number,
): { numbers: number[]; truncated: boolean } {
    const k = multipliers.length;
    const wanted = new Set(multipliers.flatMap((_, i) => multipliers.flatMap((__, j) => (i < j ? shared(i, j) : []))));
    const reach = reacher(graph, wanted);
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

    const numbers: number[] = [];
    const chosen: number[] = [];
    let truncated = false;
    const fill = (j: number): void => {
        if (j === k) {
            if (numbers.length / k >= limit) truncated = true;
            else numbers.push(...chosen);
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
            if (truncated) return;
        }
    };
    fill(0);
    return { numbers, truncated };
}
