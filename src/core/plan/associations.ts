/**
 * Which records a many-to-many link joins. The numbers are the 1-based numbers of the records within their
 * cards, the same ones the preview and the run use.
 */
import type { TableDetail } from "../metadata";
import type { PlanAssociation, PlanNode, Scenario } from "./model";
import { recordTotals } from "./planner";

/** Most pairs one association may join; every pair is a request, so more is a data load, not test data. */
export const MAX_ASSOCIATIONS = 10_000;

export interface AssociationPair {
    from: number;
    to: number;
}

/** How many records a card stands for: its total, and one for a card for an existing record. */
function recordsOf(scenario: Scenario, nodeId: string, totals: ReadonlyMap<string, number>): number {
    return scenario.nodes.find((n) => n.id === nodeId)?.existing ? 1 : (totals.get(nodeId) ?? 0);
}

/** How many pairs an association joins, without listing them. */
export function associationCount(scenario: Scenario, association: PlanAssociation): number {
    const totals = recordTotals(scenario);
    const from = recordsOf(scenario, association.from, totals);
    const to = recordsOf(scenario, association.to, totals);
    return association.mode === "all" ? from * to : to === 0 ? 0 : from;
}

/** The pairs an association joins, in the order the run associates them. */
export function associationPairs(scenario: Scenario, association: PlanAssociation): AssociationPair[] {
    const totals = recordTotals(scenario);
    const from = recordsOf(scenario, association.from, totals);
    const to = recordsOf(scenario, association.to, totals);
    if (association.mode === "turn") return to === 0 ? [] : Array.from({ length: from }, (_, i) => ({ from: i + 1, to: (i % to) + 1 }));
    return Array.from({ length: from }, (_, f) => Array.from({ length: to }, (_, t) => ({ from: f + 1, to: t + 1 }))).flat();
}

/** The links a card takes part in, from either end. */
export function associationsOf(scenario: Scenario, nodeId: string): PlanAssociation[] {
    return (scenario.associations ?? []).filter((a) => a.from === nodeId || a.to === nodeId);
}

/** The links a card could still make: each relationship of its table with each other card of the table at its other end that is not linked yet. */
export function associationChoices(scenario: Scenario, nodeId: string, detail: TableDetail | undefined): Array<{ relationship: string; other: PlanNode }> {
    const taken = scenario.associations ?? [];
    return (detail?.manyToMany ?? []).flatMap((m) =>
        scenario.nodes
            .filter((n) => n.id !== nodeId && n.table === m.otherTable)
            .filter(
                (n) => !taken.some((a) => a.relationship === m.relationship && ((a.from === nodeId && a.to === n.id) || (a.from === n.id && a.to === nodeId))),
            )
            .map((other) => ({ relationship: m.relationship, other })),
    );
}
