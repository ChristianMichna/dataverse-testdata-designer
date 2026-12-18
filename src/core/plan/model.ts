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
    /**
     * Set when the user put the card where it stands: dragged it, dropped it from the explorer at a spot, or pasted or duplicated it. A card that was not placed by hand follows its link partner
     * when it gets linked (see moveBesidePartner); "Tidy up" clears the mark. Absent means not placed by hand.
     */
    placedByHand?: true;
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
    /**
     * Absent: the card is the first record that matches. Present: the card is a pool of the first `size` records that match,
     * and the records pointing to the card are handed one of them each, in turn or by chance (the same for the same seed).
     */
    pool?: ExistingPool;
}

export interface ExistingPool {
    size: number;
    order: "turn" | "random";
}

/** The most records a pool takes: one query answers it, and a pool of more is hardly a choice of people or products. */
export const MAX_POOL = 50;

/** What a "faker" setting can produce; the generator maps each to a kind of fake text. */
export const FAKER_CATEGORIES = [
    "firstName",
    "lastName",
    "fullName",
    "company",
    "jobTitle",
    "city",
    "street",
    "zipCode",
    "country",
    "email",
    "phone",
    "url",
    "word",
    "sentence",
] as const;
export type FakerCategory = (typeof FAKER_CATEGORIES)[number];
export const isFakerCategory = (value: unknown): value is FakerCategory => FAKER_CATEGORIES.includes(value as FakerCategory);

/** The kinds of sample file a "file" setting can write: a small, valid file of the format. */
export const FILE_FORMATS = ["png", "txt", "csv", "pdf"] as const;
export type FileFormat = (typeof FILE_FORMATS)[number];
export const isFileFormat = (value: unknown): value is FileFormat => FILE_FORMATS.includes(value as FileFormat);

/** A value a column can be given directly. */
export type FixedValue = string | number | boolean;

/** One entry of a "list" setting; an entry with weight 3 is picked three times as often as one with weight 1. */
export interface ListItem {
    value: FixedValue;
    weight: number;
}

/**
 * How the values of one column are made for the records of a card. Only columns with a setting (and the
 * required ones) are written to a record.
 *  - fixed: the same value for every record.
 *  - pattern: text where {n} becomes the record's number within the card and {lookup.column} the value
 *    of that column on the parent record the lookup points to, e.g. "Anfrage {n} von {kunde.lastname}".
 *  - list: one of several values, by weight.
 *  - sequence: start, start + step, start + 2 * step, … (number columns).
 *  - range: a random number or date between two ends, both included (number and date columns).
 *  - faker: a kind of fake text (text columns).
 *  - file: a small sample file as base64 (image columns, and text columns that hold a file such as a note's attachment).
 *  - generated: the column is on the card and the generator picks the value.
 */
export type FieldSetting =
    | { kind: "fixed"; value: FixedValue }
    | { kind: "pattern"; pattern: string }
    | { kind: "list"; items: ListItem[] }
    | { kind: "sequence"; start: number; step: number }
    /**
     * A draw between two numbers or two dates. For dates, `spread` hands the moments out evenly from `min` to `max` in the order of
     * the card's records (instead of by chance) and `weekdays` moves a Saturday or Sunday to the nearest working day inside the range.
     */
    | { kind: "range"; min: string | number; max: string | number; spread?: true; weekdays?: true }
    | { kind: "faker"; category: FakerCategory }
    | { kind: "file"; format: FileFormat }
    | { kind: "generated" };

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

/**
 * A link between the records of two cards through a many-to-many relationship, made after all records exist.
 * all: every record of `from` is associated with every record of `to`. turn: the records of `from` are
 * associated with the records of `to` in turn, one each. The relationship may be read from either side.
 */
export interface PlanAssociation {
    id: string;
    from: string;
    to: string;
    /** Schema name of the relationship, e.g. "new_anfrage_product". */
    relationship: string;
    mode: "all" | "turn";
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
    /** Many-to-many links between cards; absent means none. */
    associations?: PlanAssociation[];
    /** Factor for the count of every card that is not created per parent; absent means 1. */
    scale?: number;
    /** Columns without a setting get the values at their limits (longest text, smallest and largest number, empty); absent means off. */
    edgeCases?: boolean;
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
    | "has-lookups"
    | "no-relationship"
    | "already-associated";

export type CommandResult = { ok: true; scenario: Scenario } | { ok: false; error: PlanError };
