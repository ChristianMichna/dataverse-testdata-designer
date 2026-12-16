import { previewRun } from "../core/generate";
import { prefixColumn, type Scenario } from "../core/plan";
import type { TableDetail } from "../core/metadata";

/**
 * The names the run gives the first `limit` records of each card, by node id, from the same
 * function and seed the run uses (`now` only shapes dates, never a text column). A card whose table has no column for the run prefix is left out.
 */
export function recordNames(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>, seed: number, limit: number): Map<string, string[]> {
    const { records } = previewRun(scenario, tables, { seed, now: new Date(), maxPerCard: limit });
    const byCard = new Map<string, string[]>();
    for (const r of records) {
        const table = scenario.nodes.find((n) => n.id === r.nodeId)?.table;
        const detail = table ? tables[table] : undefined;
        const column = detail && prefixColumn(detail);
        if (!column) continue;
        byCard.set(r.nodeId, [...(byCard.get(r.nodeId) ?? []), String(r.values[column] ?? "")]);
    }
    return byCard;
}
