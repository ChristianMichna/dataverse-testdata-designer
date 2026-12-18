/**
 * Cards for existing records: before a run creates anything, each of them is looked up in the
 * environment by its column and value. The query is built here so the fake, PPTB and a live
 * environment answer the same URL (the contract suite checks that).
 */
import type { TableDetail } from "../metadata";
import type { ExistingRecord, PlanNode, Scenario } from "../plan";
import type { DataverseClient } from "../ports";

/** Why no record was found for a card. */
export interface UnresolvedRecord {
    nodeId: string;
    message: string;
}

/** An OData literal: text in single quotes with quotes doubled and special characters encoded, others as they are. */
function literal(value: string | number | boolean): string {
    return typeof value === "string" ? `'${encodeURIComponent(value.replaceAll("'", "''"))}'` : String(value);
}

/** The query for the first `limit` records of a table whose `column` equals `value`; answers { value: [{ <idColumn>: id }] }. */
export function existingRecordUrl(entitySet: string, idColumn: string, column: string, value: string | number | boolean, limit = 1): string {
    return recordsUrl(entitySet, [idColumn], column, value, limit);
}

/** The query for the first `limit` records of a table whose `column` equals `value`, with the columns named in `select`. */
export function recordsUrl(entitySet: string, select: readonly string[], column: string, value: string | number | boolean, limit: number): string {
    return `${entitySet}?$select=${select.join(",")}&$filter=${column} eq ${literal(value)}&$top=${String(limit)}`;
}

/** The ids of the first records that match: one, or the pool's size. */
async function find(client: DataverseClient, detail: TableDetail, existing: ExistingRecord): Promise<string[]> {
    if (existing.column === null || existing.value === null) throw new Error(`The card for ${detail.table.logicalName} does not say which record it means.`);
    const idColumn = detail.table.primaryIdColumn;
    const url = existingRecordUrl(detail.table.entitySetName, idColumn, existing.column, existing.value, existing.pool?.size ?? 1);
    const answer = (await client.getJson(url)) as { value?: Array<Record<string, unknown>> };
    return (answer.value ?? []).flatMap((row) => (typeof row[idColumn] === "string" ? [row[idColumn]] : []));
}

/** The cards for existing records that something points to, by a lookup or a many-to-many link; the others are not looked up. */
export function existingCardsInUse(scenario: Scenario): PlanNode[] {
    const used = new Set([...scenario.edges.map((e) => e.to), ...(scenario.associations ?? []).flatMap((a) => [a.from, a.to])]);
    return scenario.nodes.filter((n) => n.existing && used.has(n.id));
}

/**
 * The ids of the existing records each card in `scenario` stands for, by node id (one, or the records of a pool), for the cards that
 * something points to or links to. A card whose record is missing, or whose lookup fails, is reported instead.
 */
export async function resolveExistingRecords(
    scenario: Scenario,
    tables: Readonly<Record<string, TableDetail>>,
    client: DataverseClient | undefined,
): Promise<{ ids: Map<string, string[]>; unresolved: UnresolvedRecord[] }> {
    const ids = new Map<string, string[]>();
    const unresolved: UnresolvedRecord[] = [];
    for (const node of existingCardsInUse(scenario)) {
        const detail = tables[node.table];
        if (!node.existing || !detail) continue;
        try {
            if (!client) throw new Error("There is no connection to look the record up.");
            const found = await find(client, detail, node.existing);
            if (found.length > 0) ids.set(node.id, found);
            else
                unresolved.push({
                    nodeId: node.id,
                    message: `No ${node.table} record with ${String(node.existing.column)} = ${String(node.existing.value)} found.`,
                });
        } catch (error) {
            unresolved.push({ nodeId: node.id, message: error instanceof Error ? error.message : String(error) });
        }
    }
    return { ids, unresolved };
}
