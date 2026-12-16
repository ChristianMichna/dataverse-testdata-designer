/**
 * Plan commands: pure functions from one scenario to the next. The canvas, the keyboard
 * path and later the MCP tools all change a plan only through these.
 */
import type { LookupInfo } from "../metadata";
import type { CommandResult, PlanEdge, PlanNode, Position, Scenario } from "./model";

export const MIN_COUNT = 1;
export const MAX_COUNT = 1000;

export function emptyScenario(name = "Szenario 1"): Scenario {
    return { id: "s1", name, nodes: [], edges: [] };
}

function nextId(prefix: string, taken: readonly { id: string }[]): string {
    const numbers = taken.map((item) => Number(item.id.slice(prefix.length))).filter(Number.isFinite);
    return `${prefix}${Math.max(0, ...numbers) + 1}`;
}

export function addNode(scenario: Scenario, table: string, position: Position): { scenario: Scenario; node: PlanNode } {
    const node: PlanNode = { id: nextId("n", scenario.nodes), table, alias: null, count: 1, position };
    return { scenario: { ...scenario, nodes: [...scenario.nodes, node] }, node };
}

/**
 * After edges were removed: a node that lost its perParent edge but still has others lets the
 * first remaining one take over, so "count per parent" never silently turns into "count in total".
 */
function keepPerParent(edges: readonly PlanEdge[]): PlanEdge[] {
    return edges.map((e, i) => {
        if (e.mode === "perParent") return e;
        const fromEdges = edges.filter((o) => o.from === e.from);
        const takesOver = !fromEdges.some((o) => o.mode === "perParent") && edges.findIndex((o) => o.from === e.from) === i;
        return takesOver ? { ...e, mode: "perParent" } : e;
    });
}

export function removeNode(scenario: Scenario, nodeId: string): Scenario {
    return {
        ...scenario,
        nodes: scenario.nodes.filter((n) => n.id !== nodeId),
        edges: keepPerParent(scenario.edges.filter((e) => e.from !== nodeId && e.to !== nodeId)),
    };
}

function updateNode(scenario: Scenario, nodeId: string, change: Partial<Omit<PlanNode, "id" | "table">>): Scenario {
    return { ...scenario, nodes: scenario.nodes.map((n) => (n.id === nodeId ? { ...n, ...change } : n)) };
}

export function moveNode(scenario: Scenario, nodeId: string, position: Position): Scenario {
    return updateNode(scenario, nodeId, { position });
}

/** Clamps to MIN_COUNT..MAX_COUNT and whole numbers. */
export function setCount(scenario: Scenario, nodeId: string, count: number): Scenario {
    const clamped = Math.min(MAX_COUNT, Math.max(MIN_COUNT, Math.round(Number.isFinite(count) ? count : MIN_COUNT)));
    return updateNode(scenario, nodeId, { count: clamped });
}

export function setAlias(scenario: Scenario, nodeId: string, alias: string): Scenario {
    return updateNode(scenario, nodeId, { alias: alias.trim() || null });
}

/** True when `start` can already reach `goal` by following edges from → to. */
function reaches(edges: readonly PlanEdge[], start: string, goal: string): boolean {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
        const current = stack.pop() as string;
        if (current === goal) return true;
        if (seen.has(current)) continue;
        seen.add(current);
        for (const e of edges) if (e.from === current) stack.push(e.to);
    }
    return false;
}

/**
 * The rules the commands keep, checked on a whole scenario (for imported files). Returns the
 * first broken rule in words, or null. Lookup columns themselves are checked against metadata later.
 */
export function brokenPlanRule(scenario: Scenario): string | null {
    const tableOf = new Map(scenario.nodes.map((n) => [n.id, n.table]));
    for (const e of scenario.edges) {
        if (e.from === e.to) return `edge ${e.id} points to its own node`;
        if (tableOf.get(e.to) !== e.targetTable) return `edge ${e.id} has targetTable "${e.targetTable}" but its node is "${tableOf.get(e.to) ?? ""}"`;
        if (
            reaches(
                scenario.edges.filter((o) => o !== e),
                e.to,
                e.from,
            )
        )
            return `edge ${e.id} closes a cycle`;
    }
    const perParent = scenario.edges.filter((e) => e.mode === "perParent").map((e) => e.from);
    const twice = perParent.find((from, i) => perParent.indexOf(from) !== i);
    return twice ? `node ${twice} has more than one perParent edge` : null;
}

/**
 * Binds the lookup `column` of node `from` to node `to`. Each lookup column holds at most one
 * edge, so binding it again replaces the old edge. The first edge of a node decides its count
 * per parent; further edges assign records. When that edge goes, the next one takes over. Cycles are refused because parents are created first.
 */
export function connect(scenario: Scenario, edge: { from: string; column: string; to: string }, lookupsOfFrom: readonly LookupInfo[]): CommandResult {
    const from = scenario.nodes.find((n) => n.id === edge.from);
    const to = scenario.nodes.find((n) => n.id === edge.to);
    if (!from || !to) return { ok: false, error: "unknown-node" };
    if (from.id === to.id) return { ok: false, error: "self-reference" };
    const lookup = lookupsOfFrom.find((l) => l.column === edge.column);
    if (!lookup) return { ok: false, error: "not-a-lookup" };
    if (!lookup.targets.some((t) => t.table === to.table)) return { ok: false, error: "wrong-target" };

    const others = scenario.edges.filter((e) => !(e.from === from.id && e.column === edge.column));
    if (reaches(others, to.id, from.id)) return { ok: false, error: "cycle" };

    const hasPerParent = others.some((e) => e.from === from.id && e.mode === "perParent");
    const replaced = scenario.edges.find((e) => e.from === from.id && e.column === edge.column);
    const next: PlanEdge = {
        id: replaced?.id ?? nextId("e", scenario.edges),
        from: from.id,
        to: to.id,
        column: edge.column,
        targetTable: to.table,
        mode: hasPerParent ? "assign" : "perParent",
    };
    return { ok: true, scenario: { ...scenario, edges: [...others, next] } };
}

/**
 * Connects `from` to `to` through the first lookup that can point to `to` and is still free.
 * Used when an edge is drawn on the canvas without naming a column.
 */
export function connectFirstFree(scenario: Scenario, from: string, to: string, lookupsOfFrom: readonly LookupInfo[]): CommandResult {
    const target = scenario.nodes.find((n) => n.id === to);
    if (!target || !scenario.nodes.some((n) => n.id === from)) return { ok: false, error: "unknown-node" };
    const bound = new Set(scenario.edges.filter((e) => e.from === from).map((e) => e.column));
    const free = lookupsOfFrom.find((l) => !bound.has(l.column) && l.targets.some((t) => t.table === target.table));
    if (!free) return { ok: false, error: "no-free-lookup" };
    return connect(scenario, { from, column: free.column, to }, lookupsOfFrom);
}

export function disconnect(scenario: Scenario, from: string, column: string): Scenario {
    return { ...scenario, edges: keepPerParent(scenario.edges.filter((e) => !(e.from === from && e.column === column))) };
}

export interface LookupChoice {
    lookup: LookupInfo;
    /** Nodes this lookup may point to. */
    candidates: PlanNode[];
    /** The edge that binds this lookup now, if any. */
    current: PlanEdge | null;
}

/** For each lookup of a node: the nodes it may point to, and the one it points to now. */
export function lookupChoices(scenario: Scenario, nodeId: string, lookups: readonly LookupInfo[]): LookupChoice[] {
    return lookups.map((lookup) => ({
        lookup,
        candidates: scenario.nodes.filter((n) => n.id !== nodeId && lookup.targets.some((t) => t.table === n.table)),
        current: scenario.edges.find((e) => e.from === nodeId && e.column === lookup.column) ?? null,
    }));
}
