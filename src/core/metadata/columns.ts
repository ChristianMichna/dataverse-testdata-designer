import type { ColumnInfo, LookupInfo } from "./model";

/** Columns a record cannot be created without. The primary id is excluded: Dataverse assigns it. */
export function isRequired(column: ColumnInfo): boolean {
    return !column.isPrimaryId && (column.requiredLevel === "required" || column.requiredLevel === "system");
}

/** Lookups a record cannot be created without. The owner is left out: it defaults to the user who creates the record. */
export function isLookupRequired(lookup: LookupInfo): boolean {
    return (lookup.requiredLevel === "required" || lookup.requiredLevel === "system") && lookup.type !== "owner";
}
