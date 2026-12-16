/**
 * What a plan card is made of, worked out from the plan and the table's metadata: the lookup rows, the columns on
 * the card, what can still be added and the statuses to choose from. The card on the canvas shows it, the inspector edits it.
 */
import type { ColumnInfo, LookupInfo, TableDetail } from "../core/metadata";
import { editableKind, lookupRows, statusChoices, type PlanNode, type Scenario } from "../core/plan";

interface FieldRow {
    name: string;
    /** Null when the environment does not know the column (an imported plan): it can only be removed. */
    column: ColumnInfo | null;
}

export interface CardModel {
    rows: ReturnType<typeof lookupRows>;
    addableLookups: LookupInfo[];
    /** Columns on the card, in the order they were added. */
    fieldRows: FieldRow[];
    addableFields: ColumnInfo[];
    statuses: ReturnType<typeof statusChoices>;
}

export function cardModel(scenario: Scenario, node: PlanNode, table: TableDetail | undefined, shownLookups: readonly string[]): CardModel {
    const rows = lookupRows(scenario, node.id, table?.lookups, shownLookups);
    return {
        rows,
        addableLookups: (table?.lookups ?? []).filter((l) => !rows.some((r) => r.column === l.column)),
        fieldRows: table ? Object.keys(node.fields).map((name) => ({ name, column: table.columns.find((c) => c.logicalName === name) ?? null })) : [],
        addableFields: (table?.columns ?? [])
            .filter((c) => editableKind(c) && !(c.logicalName in node.fields))
            .sort((a, b) => a.displayName.localeCompare(b.displayName)),
        statuses: table ? statusChoices(table.columns) : [],
    };
}
