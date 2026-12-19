/** Normalised metadata the rest of the core and the UI work with. */

export interface TableSummary {
    /** Id of the table's metadata; solution components refer to a table by it. */
    metadataId: string;
    logicalName: string;
    schemaName: string;
    displayName: string;
    entitySetName: string;
    primaryIdColumn: string;
    /** Null for tables without a primary name column (some intersect and system tables). */
    primaryNameColumn: string | null;
    isCustom: boolean;
    isActivity: boolean;
    /** N:N helper tables. Hidden in the explorer by default. */
    isIntersect: boolean;
    /** Status reason changes must follow each reason's allowed transitions. */
    enforceStateTransitions: boolean;
}

/** A solution the table list can be narrowed to. */
export interface SolutionSummary {
    id: string;
    uniqueName: string;
    displayName: string;
    isManaged: boolean;
}

export type RequiredLevel = "none" | "recommended" | "required" | "system";

interface ColumnBase {
    logicalName: string;
    schemaName: string;
    displayName: string;
    /** Dataverse AttributeTypeName, e.g. "StringType". Kept for diagnostics. */
    rawType: string;
    requiredLevel: RequiredLevel;
    isValidForCreate: boolean;
    isValidForUpdate: boolean;
    isPrimaryId: boolean;
    isPrimaryName: boolean;
    isCustom: boolean;
    /** Set for helper columns such as "parentcustomeridname" that belong to another column. */
    attributeOf: string | null;
    /** A column Dataverse works out itself (SourceType 1 calculated, 2 rollup); null for an ordinary column. */
    computed: "calculated" | "rollup" | null;
    /** The environment marks the column as deprecated (a newer one replaced it); it is still settable but holds nothing useful. */
    deprecated: boolean;
    /** The column can be on a form, so a person could type into it; false for plumbing such as time zone caches and process paths. */
    onForms: boolean;
}

export interface ChoiceOption {
    value: number;
    label: string;
}

export interface StatusOption extends ChoiceOption {
    /** The statecode value this status reason belongs to. */
    state: number;
    /** Reasons this one may change to when the table enforces transitions; null when the environment lists none. */
    transitions: number[] | null;
}

export interface StateOption extends ChoiceOption {
    /** The status reason a record gets when it enters this state without one. */
    defaultReason: number | null;
}

type NumberType = "bigint" | "decimal" | "double" | "money";
type LookupType = "lookup" | "customer" | "owner";

export type ColumnInfo = ColumnBase &
    // Constraints are null when the environment did not report them; generators must not invent values.
    (
        | { type: "text"; maxLength: number | null; format: string | null }
        | { type: "memo"; maxLength: number | null }
        | { type: NumberType; min: number | null; max: number | null; precision: number | null }
        /** `format` says what the whole number means: None, Duration, or a code of a fixed list (TimeZone, Language, Locale). */
        | { type: "integer"; min: number | null; max: number | null; precision: number | null; format: string | null }
        | { type: "boolean"; trueOption: ChoiceOption; falseOption: ChoiceOption }
        | { type: "datetime"; dateOnly: boolean; behavior: string }
        | { type: "choice" | "choices"; options: ChoiceOption[] }
        | { type: "state"; options: StateOption[] }
        | { type: "status"; options: StatusOption[] }
        | { type: LookupType; targets: string[] }
        | { type: "image" }
        | { type: "uniqueidentifier" | "other" }
    );

interface LookupTarget {
    table: string;
    referencedColumn: string;
    /** Single-valued navigation property used for `<nav>@odata.bind` when creating. */
    navigationProperty: string;
    relationship: string;
}

/**
 * One lookup column with every table it may point to. A table can have any number of
 * these, including several pointing to the same table (e.g. three contact lookups).
 */
export interface LookupInfo {
    column: string;
    displayName: string;
    type: LookupType;
    requiredLevel: RequiredLevel;
    targets: LookupTarget[];
}

/** A lookup on another table pointing at this one (1:N seen from here). */
export interface ReferencingLookup {
    table: string;
    column: string;
    relationship: string;
}

/** A many-to-many relationship seen from this table: records of this table and of `otherTable` can be associated through it. */
export interface ManyToManyInfo {
    /** The relationship's schema name, which names it when records are associated. */
    relationship: string;
    otherTable: string;
}

export interface TableDetail {
    table: TableSummary;
    columns: ColumnInfo[];
    lookups: LookupInfo[];
    referencedBy: ReferencingLookup[];
    manyToMany: ManyToManyInfo[];
}
