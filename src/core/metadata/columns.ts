import type { ColumnInfo } from "./model";

/** Columns a record cannot be created without. The primary id is excluded: Dataverse assigns it. */
export function isRequired(column: ColumnInfo): boolean {
    return !column.isPrimaryId && (column.requiredLevel === "required" || column.requiredLevel === "system");
}
