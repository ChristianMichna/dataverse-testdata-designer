/**
 * What a plan card is made of, worked out from the plan and the table's metadata: the lookup rows, the columns on
 * the card and the statuses to choose from. The card on the canvas shows it, the inspector edits it.
 */
import type { ColumnInfo, LookupInfo, TableDetail } from "../core/metadata";
import {
    canFindBy,
    editableKind,
    lookupRows,
    multiplierOptions,
    multipliersOf,
    planStructure,
    sharedAncestors,
    statusChoices,
    type PlanEdge,
    type PlanNode,
    type Scenario,
} from "../core/plan";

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

/** The columns an existing record can be found by, by display name. */
export function findableColumns(table: TableDetail | undefined): ColumnInfo[] {
    return (table?.columns ?? []).filter(canFindBy).sort((a, b) => a.displayName.localeCompare(b.displayName));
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

interface ForEachOption {
    edge: PlanEdge;
    /** The lookup's display name (its column name when the environment does not know it). */
    lookup: string;
    checked: boolean;
    /** What the card would create in total with this option switched; null when it cannot be switched. */
    totalIfSwitched: number | null;
    /** The total is only a lower bound: the card would create more than it says (see `PlanStructure.truncated`). */
    truncatedIfSwitched: boolean;
}

export interface ForEachModel {
    options: ForEachOption[];
    /** The cards the card is created for each record of. */
    parents: Array<{ nodeId: string; total: number }>;
    /** The cards its parents share an ancestor card with (the combinations have to agree there); empty when every combination is made. */
    shared: string[];
    total: number;
    /** The total is only a lower bound: the card would create more than it says. */
    truncated: boolean;
    /** Combinations of parent records the card creates its records for; `count` records each. */
    combinations: number;
}

/**
 * The card's "created for each" choice: its bound lookups to cards that create records, which of them multiply, and what
 * every option would make of the total. Null when the card has nothing to choose from.
 */
export function forEachModel(scenario: Scenario, node: PlanNode, rows: CardModel["rows"]): ForEachModel | null {
    const existing = new Set(scenario.nodes.filter((n) => n.existing).map((n) => n.id));
    const bound = rows.flatMap((row) =>
        row.current && !existing.has(row.current.to) ? [{ edge: row.current, lookup: row.lookup?.displayName ?? row.column }] : [],
    );
    if (bound.length === 0) return null;
    const chosen = multipliersOf(scenario, node.id);
    const { totals, truncated } = planStructure(scenario);
    const ifSwitched = multiplierOptions(scenario, node.id);
    const options = bound.map(({ edge, lookup }): ForEachOption => {
        const option = ifSwitched.find((o) => o.edge.column === edge.column);
        return { edge, lookup, checked: option?.checked ?? false, totalIfSwitched: option?.total ?? null, truncatedIfSwitched: option?.truncated ?? false };
    });
    const total = totals.get(node.id) ?? 0;
    return {
        options,
        parents: chosen.map((e) => ({ nodeId: e.to, total: totals.get(e.to) ?? 0 })),
        shared: sharedAncestors(scenario, node.id),
        total,
        truncated: truncated.has(node.id),
        combinations: total / node.count,
    };
}
