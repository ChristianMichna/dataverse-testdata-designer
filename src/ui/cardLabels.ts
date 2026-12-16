import type { PlanNode } from "../core/plan";

/** Card labels by node id: the alias, else the table's display name, numbered when a table appears more than once. */
export function cardLabels(
    scenario: { nodes: ReadonlyArray<Pick<PlanNode, "id" | "table" | "alias">> },
    displayName: (table: string) => string,
): Record<string, string> {
    const unnamed = scenario.nodes.filter((n) => !n.alias);
    return Object.fromEntries(
        scenario.nodes.map((n) => {
            if (n.alias) return [n.id, n.alias];
            const same = unnamed.filter((o) => o.table === n.table);
            return [n.id, same.length > 1 ? `${displayName(n.table)} (${same.indexOf(n) + 1})` : displayName(n.table)];
        }),
    );
}
