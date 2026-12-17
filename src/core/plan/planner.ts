/**
 * The execution plan: in which order the cards' records are created and how many there are.
 * Parents come first because children need their ids. Assumes a scenario that keeps the plan
 * rules (no cycles), as every command and the collection reader guarantee.
 */
import type { Scenario } from "./model";

export interface PlanStep {
    nodeId: string;
    table: string;
    /** Records of this card in the whole run: its count, times the parent's total for a per-parent lookup. */
    total: number;
}

const isExistingIn = (scenario: Scenario, nodeId: string) => scenario.nodes.some((n) => n.id === nodeId && n.existing);

/**
 * Records per card in the whole run: its count, times the parent's total for a per-parent lookup.
 * The plan's scale factor multiplies the cards that have no such parent, so a chain grows evenly.
 */
export function recordTotals(scenario: Scenario): Map<string, number> {
    const totals = new Map<string, number>();
    const totalOf = (nodeId: string): number => {
        const known = totals.get(nodeId);
        if (known !== undefined) return known;
        const node = scenario.nodes.find((n) => n.id === nodeId);
        // An existing record is one record for the cards that point to it, however often it is used; the scale factor leaves it alone.
        if (node?.existing) {
            totals.set(nodeId, 1);
            return 1;
        }
        const count = node?.count ?? 0;
        // Records per existing record are not "per parent": there is only one, so such a card counts as a root and the factor applies.
        const perParent = scenario.edges.find((e) => e.from === nodeId && e.mode === "perParent" && !isExistingIn(scenario, e.to));
        const result = perParent ? count * totalOf(perParent.to) : count * (scenario.scale ?? 1);
        totals.set(nodeId, result);
        return result;
    };
    for (const node of scenario.nodes) totalOf(node.id);
    return totals;
}

/** Records the whole run creates; a card for an existing record creates none. */
export function totalRecords(scenario: Scenario): number {
    const totals = recordTotals(scenario);
    return scenario.nodes.reduce((sum, n) => sum + (n.existing ? 0 : (totals.get(n.id) ?? 0)), 0);
}

/**
 * Levels of cards that create records; every card's lookups point to cards of earlier levels, so levels have no gaps.
 * A card for an existing record is no step: it creates nothing, and the cards pointing to it start at level 0.
 */
export function buildPlan(scenario: Scenario): PlanStep[][] {
    const level = new Map<string, number>();
    const levelOf = (nodeId: string): number => {
        const known = level.get(nodeId);
        if (known !== undefined) return known;
        if (scenario.nodes.find((n) => n.id === nodeId)?.existing) return -1;
        const parents = scenario.edges.filter((e) => e.from === nodeId).map((e) => levelOf(e.to) + 1);
        const result = Math.max(0, ...parents);
        level.set(nodeId, result);
        return result;
    };
    const totals = recordTotals(scenario);
    const levels: PlanStep[][] = [];
    for (const node of scenario.nodes.filter((n) => !n.existing)) {
        const steps = (levels[levelOf(node.id)] ??= []);
        steps.push({ nodeId: node.id, table: node.table, total: totals.get(node.id) ?? 0 });
    }
    return levels;
}
