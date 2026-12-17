/**
 * The plan a user designs: a scenario is a graph of nodes (tables) and edges (lookups).
 * It holds logical names only, never record ids, so it runs on every environment
 * with the same tables.
 */

export interface Position {
    x: number;
    y: number;
}

export interface PlanNode {
    id: string;
    table: string;
    /** Name shown on the card when the same table appears more than once, e.g. "Vermittler". */
    alias: string | null;
    /** Records to create: in total, or per parent record (or per combination of parent records) when the node has perParent edges. */
    count: number;
    position: Position;
    /** Values the user chose per column. Columns without an entry are generated when required, else left out of the record. */
    fields: Record<string, FieldSetting>;
    /** The status the records end in; null keeps the status Dataverse gives a new record. */
    status: TargetStatus | null;
    /**
     * Set when the card stands for one record that already exists in the environment instead of creating
     * records: the run looks it up by this column and value (the first match) and binds the records that
     * point to the card to it. Such a card has count 1, no fields, no status and no lookups of its own,
     * and a cleanup never touches it.
     */
    existing?: ExistingRecord;
}

/** How an existing record is found. Both parts are empty until the user has chosen them. */
export interface ExistingRecord {
    column: string | null;
    value: string | number | boolean | null;
}

/**
 * A fixed value, a text pattern where {n} becomes the record's number within the card, or "generated":
 * the column is on the card and the generator picks the value. Only columns with a setting (and the
 * required ones) are written to a record.
 */
export type FieldSetting = { kind: "fixed"; value: string | number | boolean } | { kind: "pattern"; pattern: string } | { kind: "generated" };

/** statecode and statuscode; the reason must belong to the state. */
export interface TargetStatus {
    state: number;
    reason: number;
}

/**
 * An edge points from the record holding the lookup (`from`) to the record it refers to (`to`).
 * perParent ("for each"): `from` records are created for each `to` record. A card may have several such edges: every
 * combination of the parents' records is created, as far as the parents agree on the ancestors they share (see
 * structure.ts). assign ("spread"): `to` records are handed out to the `from` records in turn, without changing the count.
 * Files written before several "for each" lookups were possible have at most one per card and read as before.
 */
export interface PlanEdge {
    id: string;
    from: string;
    to: string;
    column: string;
    /** The table of `to`; needed for polymorphic lookups such as customer or owner. */
    targetTable: string;
    mode: "perParent" | "assign";
}

/** Languages of the generated names and places. German is the default and is not written to the file. */
export const DATA_LOCALES = ["de", "en", "fr"] as const;
export type DataLocale = (typeof DATA_LOCALES)[number];
export const DEFAULT_LOCALE: DataLocale = "de";

export interface Scenario {
    id: string;
    name: string;
    nodes: PlanNode[];
    edges: PlanEdge[];
    /** Language of the generated values; absent means German. */
    locale?: DataLocale;
    /** Factor for the count of every card that is not created per parent; absent means 1. */
    scale?: number;
}

export interface Collection {
    format: "tdg-collection";
    version: 1;
    name: string;
    scenarios: Scenario[];
}

/** Why a command was refused. The UI turns the code into a message. */
export type PlanError =
    | "unknown-node"
    | "metadata-missing"
    | "not-a-lookup"
    | "wrong-target"
    | "self-reference"
    | "cycle"
    | "no-free-lookup"
    | "not-bound"
    | "not-editable"
    | "invalid-value"
    | "invalid-status"
    | "existing-record"
    | "not-existing-record"
    | "has-lookups";

export type CommandResult = { ok: true; scenario: Scenario } | { ok: false; error: PlanError };
