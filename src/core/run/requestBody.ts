/**
 * What a create request holds, shared by the run and by the code export (which writes the same requests as code): the
 * values as the Web API expects them, the property a lookup is bound through, and the status a new record is created in.
 */
import type { GeneratedValue, PreviewRecord } from "../generate";
import type { ColumnInfo, TableDetail } from "../metadata";
import { INITIAL_STATE, type PlanNode, type Scenario } from "../plan";

/**
 * A value as the Web API expects it. Columns with the DateOnly behaviour are Edm.Date ("2026-12-16");
 * every other date column is Edm.DateTimeOffset, so dates become midnight UTC and date-times
 * ("2026-12-16T10:30", the UTC time the preview shows) get seconds and a zone.
 */
function webApiValue(column: ColumnInfo | undefined, value: GeneratedValue): unknown {
    if (column?.type !== "datetime" || column.behavior === "DateOnly" || typeof value !== "string") return value;
    return column.dateOnly ? `${value}T00:00:00Z` : `${value}:00Z`;
}

export function webApiValues(values: PreviewRecord["values"], detail: TableDetail): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
            name,
            webApiValue(
                detail.columns.find((c) => c.logicalName === name),
                value,
            ),
        ]),
    );
}

/** The navigation property a lookup column of a card is bound through, and the entity set of the record it points to. */
export function lookupBinding(
    scenario: Scenario,
    tables: Readonly<Record<string, TableDetail>>,
    node: PlanNode,
    column: string,
): { property: string; entitySet: string } {
    const edge = scenario.edges.find((e) => e.from === node.id && e.column === column);
    const target = tables[node.table]?.lookups.find((l) => l.column === column)?.targets.find((t) => t.table === edge?.targetTable);
    const entitySet = edge && tables[edge.targetTable]?.table.entitySetName;
    if (!target || !entitySet) throw new Error(`No navigation property for ${node.table}.${column}.`);
    return { property: `${target.navigationProperty}@odata.bind`, entitySet };
}

/** A card whose records end in the initial state sets the reason on create; any other target is reached by status steps after the create. */
export function statusOnCreate(node: PlanNode): Record<string, number> {
    return node.status?.state === INITIAL_STATE ? { statuscode: node.status.reason } : {};
}
