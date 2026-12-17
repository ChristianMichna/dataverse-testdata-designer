/**
 * A plan derived from an existing record: the record becomes a card with its values as fixed values, and every lookup it
 * has becomes a card for the record it points to: a card for an existing record (found by its name, so the first record
 * with that name is used) or, when asked, a copy of that record. The result is the short plan form an AI hands in, so the
 * same reader completes and checks it. Dates are left out (relative dates fit test data better), and so are the lookups of
 * copied parents.
 */
import { canFindBy, editableKind, fitsSearchValue, prefixColumn } from "../plan";
import type { ColumnInfo, LookupInfo, TableDetail } from "../metadata";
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

/** Why no plan could be made; the interface words it. */
export type DeriveFailure =
    | { kind: "column"; column: string }
    | { kind: "notFound"; table: string; column: string; value: string }
    | { kind: "ambiguous"; table: string; column: string; value: string };

export type DeriveResult = { ok: true; name: string; plan: DerivedPlan } | { ok: false; failure: DeriveFailure };

type Row = Record<string, unknown>;
type Search = string | number | boolean;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** The text typed for a column as the value to search for, or null when it does not fit the column. */
export function parseSearchValue(column: ColumnInfo, text: string): Search | null {
    const typed = text.trim();
    if (typed === "") return null;
    const value: Search =
        column.type === "boolean"
            ? typed === "true"
                ? true
                : typed === "false"
                  ? false
                  : typed
            : NUMBER.test(typed) && column.type !== "text"
              ? Number(typed)
              : typed;
    return fitsSearchValue(column, value) ? value : null;
}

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

/** The status of a record when it is not the one a new record starts with (the first reason of the first state). */
function statusOf(row: Row, detail: TableDetail): { state: number; reason: number } | null {
    const status = detail.columns.find((c) => c.type === "status");
    if (status?.type !== "status" || !detail.columns.some((c) => c.type === "state")) return null;
    const [state, reason] = [row.statecode, row.statuscode];
    const initial = status.options.find((o) => o.state === 0)?.value;
    return typeof state === "number" && typeof reason === "number" && (state !== 0 || reason !== initial) ? { state, reason } : null;
}

/** The lookups a card can bind: the ones that can be written on create (not the user who created the record, its business unit …). */
function bindableLookups(detail: TableDetail): LookupInfo[] {
    return detail.lookups.filter((l) => detail.columns.find((c) => c.logicalName === l.column)?.isValidForCreate);
}

export async function derivePlanFromRecord(
    client: DataverseClient,
    loadDetail: (table: string) => Promise<TableDetail>,
    request: DeriveRequest,
): Promise<DeriveResult> {
    const read = async (detail: TableDetail, column: string, value: Search, select: readonly string[], limit: number): Promise<Row[]> => {
        const url = recordsUrl(detail.table.entitySetName, [detail.table.primaryIdColumn, ...select], column, value, limit);
        return ((await client.getJson(url)) as { value?: Row[] }).value ?? [];
    };

    const detail = await loadDetail(request.table);
    const searchColumn = detail.columns.find((c) => c.logicalName === request.column);
    if (!searchColumn || !canFindBy(searchColumn)) return { ok: false, failure: { kind: "column", column: request.column } };

    const lookups = bindableLookups(detail);
    const rootColumns = copiedColumns(detail);
    const select = [...rootColumns, ...detail.columns.filter((c) => c.type === "state" || c.type === "status")].map((c) => c.logicalName);
    const rows = await read(detail, request.column, request.value, [...new Set([...select, ...lookups.map((l) => `_${l.column}_value`)])], 2);
    const failure = { table: request.table, column: request.column, value: String(request.value) };
    const [row] = rows;
    if (!row) return { ok: false, failure: { kind: "notFound", ...failure } };
    if (rows.length > 1) return { ok: false, failure: { kind: "ambiguous", ...failure } };

    const status = statusOf(row, detail);
    const plan: DerivedPlan = {
        nodes: [{ id: "n1", table: request.table, count: 1, fields: fieldsOf(row, rootColumns), ...(status ? { status } : {}) }],
        edges: [],
    };

    /** The card made for the record a lookup points to, or null when no target table has it. */
    async function parentCard(lookup: LookupInfo, id: string): Promise<{ key: string; node: Record<string, unknown> } | null> {
        for (const target of lookup.targets) {
            const targetDetail = await loadDetail(target.table);
            const nameColumn = targetDetail.columns.find((c) => c.isPrimaryName && canFindBy(c))?.logicalName ?? prefixColumn(targetDetail);
            const copied = request.copyParents ? copiedColumns(targetDetail) : [];
            const columns = [...new Set([...(nameColumn ? [nameColumn] : []), ...copied.map((c) => c.logicalName)])];
            const [parent] = await read(targetDetail, targetDetail.table.primaryIdColumn, id, columns, 1);
            if (!parent) continue;
            const key = `${target.table}|${id}`;
            if (request.copyParents) return { key, node: { table: target.table, count: 1, fields: fieldsOf(parent, copied) } };
            const name = nameColumn ? parent[nameColumn] : undefined;
            return typeof name === "string" && nameColumn ? { key, node: { table: target.table, existing: { column: nameColumn, value: name } } } : null;
        }
        return null;
    }

    /** The cards made so far, by table and record, so a record two lookups share becomes one card. */
    const cards = new Map<string, string>();
    for (const lookup of lookups) {
        const id = row[`_${lookup.column}_value`];
        if (typeof id !== "string" || !GUID.test(id)) continue;
        const parent = await parentCard(lookup, id);
        if (!parent) continue;
        let nodeId = cards.get(parent.key);
        if (!nodeId) {
            nodeId = `n${String(plan.nodes.length + 1)}`;
            cards.set(parent.key, nodeId);
            plan.nodes.push({ id: nodeId, ...parent.node });
        }
        plan.edges.push({ from: "n1", to: nodeId, column: lookup.column });
    }
    return { ok: true, name: `${detail.table.displayName}: ${String(request.value)}`, plan };
}
