/**
 * The execution plan: in which order the cards' records are created and how many there are.
 * Parents come first because children need their ids. Assumes a scenario that keeps the plan
 * rules (no cycles), as every command and the collection reader guarantee.
 */
import type { Scenario } from "./model";
import { planStructure } from "./structure";

export interface PlanStep {
    nodeId: string;
    table: string;
    /** Records of this card in the whole run: its count, times the totals of the parents it is created for each of. */
    total: number;
}

/**
 * Records per card in the whole run: its count, times the totals of the parents it is created for each of (one parent:
 * the product; several: every combination that agrees where the parents share an ancestor, see structure.ts).
 * The plan's scale factor multiplies the cards that have no such parent, so a chain grows evenly.
 */
export function recordTotals(scenario: Scenario): Map<string, number> {
    return planStructure(scenario).totals;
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
