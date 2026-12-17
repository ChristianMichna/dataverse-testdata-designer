/**
 * What a plan card is made of, worked out from the plan and the table's metadata: the lookup rows, the columns on
 * the card and the statuses to choose from. The card on the canvas shows it, the inspector edits it.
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
    /** Columns on the card, in the order they were added. */
    fieldRows: FieldRow[];
    statuses: ReturnType<typeof statusChoices>;
}

/** What the card on the canvas shows. */
export function cardModel(scenario: Scenario, node: PlanNode, table: TableDetail | undefined, shownLookups: readonly string[]): CardModel {
    // A card for an existing record keeps the lookups, columns and status the record has.
    if (node.existing) return { rows: [], fieldRows: [], statuses: [] };
    return {
        rows: lookupRows(scenario, node.id, table?.lookups, shownLookups),
        fieldRows: table ? Object.keys(node.fields).map((name) => ({ name, column: table.columns.find((c) => c.logicalName === name) ?? null })) : [],
        statuses: table ? statusChoices(table.columns) : [],
    };
}

/** The columns an existing record can be found by: text, number, yes/no and choice columns. */
export function findableColumns(table: TableDetail | undefined): ColumnInfo[] {
    return (table?.columns ?? [])
        .filter((c) => {
            const kind = editableKind(c);
            return kind !== null && kind !== "date" && c.type !== "memo";
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** What the inspector can still add to the card: the lookups that have no row yet and the columns that take a value. */
export function addableOf(node: PlanNode, table: TableDetail | undefined, rows: CardModel["rows"]): { lookups: LookupInfo[]; fields: ColumnInfo[] } {
    return {
        lookups: (table?.lookups ?? []).filter((l) => !rows.some((r) => r.column === l.column)),
        fields: (table?.columns ?? [])
            .filter((c) => editableKind(c) && !(c.logicalName in node.fields))
            .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    };
}
