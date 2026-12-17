/**
 * A plan derived from an existing record: the record becomes a card with its values as fixed values, and every lookup it
 * has becomes a card for the record it points to: a card for an existing record (found by its name, so the first record
 * with that name is used) or, when asked, a copy of that record. The result is the short plan form an AI hands in, so the
 * same reader completes and checks it. Dates are left out (relative dates fit test data better), and so are the lookups of
 * copied parents.
 */
import { canFindBy, editableKind, prefixColumn } from "../plan";
import type { ColumnInfo, TableDetail } from "../metadata";
import type { DataverseClient } from "../ports";
import { recordsUrl } from "../run";

export interface DeriveRequest {
    table: string;
    /** A column of the table (text, number, yes/no or choice) and the value that finds the record. */
    column: string;
    value: string | number | boolean;
    /** Copy the records the lookups point to instead of pointing the plan at them. */
    copyParents: boolean;
}

/** The plan in the short form of `readAgentPlan`. */
interface DerivedPlan {
    nodes: Array<Record<string, unknown>>;
    edges: Array<{ from: string; to: string; column: string }>;
}

export type DeriveResult = { ok: true; name: string; plan: DerivedPlan } | { ok: false; error: string };

type Row = Record<string, unknown>;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The columns whose values are copied: the ones a card can set, without dates. */
function copiedColumns(detail: TableDetail): ColumnInfo[] {
    return detail.columns.filter((c) => {
        const kind = editableKind(c);
        return kind !== null && kind !== "date";
    });
}

/** The values of a record as the fixed values of a card; empty values are left out. */
function fieldsOf(row: Row, columns: readonly ColumnInfo[]): Record<string, unknown> {
    return Object.fromEntries(
        columns.flatMap((c) => (row[c.logicalName] === null || row[c.logicalName] === undefined ? [] : [[c.logicalName, row[c.logicalName]] as const])),
    );
}

/** The status of a record when it is not the first state (a new record is active). */
function statusOf(row: Row, detail: TableDetail): { state: number; reason: number } | null {
    const hasStatus = detail.columns.some((c) => c.type === "state") && detail.columns.some((c) => c.type === "status");
    const [state, reason] = [row.statecode, row.statuscode];
    return hasStatus && typeof state === "number" && typeof reason === "number" && state !== 0 ? { state, reason } : null;
}

export async function derivePlanFromRecord(
    client: DataverseClient,
    loadDetail: (table: string) => Promise<TableDetail>,
    request: DeriveRequest,
): Promise<DeriveResult> {
    const detail = await loadDetail(request.table);
    const searchColumn = detail.columns.find((c) => c.logicalName === request.column);
    if (!searchColumn || !canFindBy(searchColumn)) return { ok: false, error: `The column "${request.column}" cannot be used to find a record.` };

    const read = async (
        tableDetail: TableDetail,
        column: string,
        value: string | number | boolean,
        select: readonly string[],
        limit: number,
    ): Promise<Row[]> => {
        const answer = (await client.getJson(
            recordsUrl(tableDetail.table.entitySetName, [tableDetail.table.primaryIdColumn, ...select], column, value, limit),
        )) as { value?: Row[] };
        return answer.value ?? [];
    };
    const stateColumns = detail.columns.filter((c) => c.type === "state" || c.type === "status").map((c) => c.logicalName);
    const rootColumns = copiedColumns(detail);
    const lookupColumns = detail.lookups.map((l) => `_${l.column}_value`);
    const rows = await read(
        detail,
        request.column,
        request.value,
        [...new Set([...rootColumns.map((c) => c.logicalName), ...stateColumns, ...lookupColumns])],
        2,
    );
    if (rows.length === 0) return { ok: false, error: `No ${request.table} record with ${request.column} = ${String(request.value)} was found.` };
    const [row] = rows;
    if (rows.length > 1 || !row)
        return {
            ok: false,
            error: `More than one ${request.table} record has ${request.column} = ${String(request.value)}. Use a value that only one record has.`,
        };

    const plan: DerivedPlan = { nodes: [], edges: [] };
    const status = statusOf(row, detail);
    plan.nodes.push({ id: "n1", table: request.table, count: 1, fields: fieldsOf(row, rootColumns), ...(status ? { status } : {}) });

    /** The cards made for the records the lookups point to, so a record two lookups share becomes one card. */
    const parents = new Map<string, string>();
    for (const lookup of detail.lookups) {
        const id = row[`_${lookup.column}_value`];
        if (typeof id !== "string" || !GUID.test(id)) continue;
        for (const target of lookup.targets) {
            const targetDetail = await loadDetail(target.table).catch(() => null);
            if (!targetDetail) continue;
            const idColumn = targetDetail.table.primaryIdColumn;
            const nameColumn = targetDetail.columns.find((c) => c.isPrimaryName && canFindBy(c))?.logicalName ?? prefixColumn(targetDetail);
            const wanted = request.copyParents ? copiedColumns(targetDetail).map((c) => c.logicalName) : [];
            const select = [...new Set([...(nameColumn ? [nameColumn] : []), ...wanted])];
            const [parent] = await read(targetDetail, idColumn, id, select, 1).catch(() => []);
            if (!parent) continue;
            const key = `${target.table}|${id}`;
            let nodeId = parents.get(key);
            if (!nodeId) {
                nodeId = `n${String(plan.nodes.length + 1)}`;
                parents.set(key, nodeId);
                if (request.copyParents) plan.nodes.push({ id: nodeId, table: target.table, count: 1, fields: fieldsOf(parent, copiedColumns(targetDetail)) });
                else if (nameColumn && typeof parent[nameColumn] === "string")
                    plan.nodes.push({ id: nodeId, table: target.table, existing: { column: nameColumn, value: parent[nameColumn] } });
                else {
                    parents.delete(key);
                    continue;
                }
            }
            plan.edges.push({ from: "n1", to: nodeId, column: lookup.column });
            break;
        }
    }
    return { ok: true, name: `${detail.table.displayName}: ${String(request.value)}`, plan };
}
