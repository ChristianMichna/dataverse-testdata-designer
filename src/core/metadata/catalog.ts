import type { DataverseClient } from "../ports";
import type { TableSummary } from "./model";
import { bool, collection, readLabel, str, strOrNull, type Raw } from "./raw";

const TABLE_PROPERTIES = [
    "LogicalName",
    "SchemaName",
    "DisplayName",
    "EntitySetName",
    "PrimaryIdAttribute",
    "PrimaryNameAttribute",
    "IsCustomEntity",
    "IsActivity",
    "IsIntersect",
    "IsPrivate",
    "EnforceStateTransitions",
];

/** The $select for table metadata, shared by the catalog and the table detail. */
export const TABLE_SELECT = `$select=${TABLE_PROPERTIES.join(",")}`;

const catalogUrl = `EntityDefinitions?${TABLE_SELECT}`;

export function toTableSummary(raw: Raw): TableSummary {
    const logicalName = str(raw, "LogicalName");
    return {
        logicalName,
        schemaName: str(raw, "SchemaName") || logicalName,
        displayName: readLabel(raw.DisplayName, logicalName),
        entitySetName: str(raw, "EntitySetName"),
        primaryIdColumn: str(raw, "PrimaryIdAttribute"),
        primaryNameColumn: strOrNull(raw, "PrimaryNameAttribute"),
        isCustom: bool(raw, "IsCustomEntity"),
        isActivity: bool(raw, "IsActivity"),
        isIntersect: bool(raw, "IsIntersect"),
        enforceStateTransitions: bool(raw, "EnforceStateTransitions"),
    };
}

/** All tables a user can work with, sorted by display name. Private tables are left out. */
export async function loadTableCatalog(client: DataverseClient): Promise<TableSummary[]> {
    const rows = collection(await client.getJson(catalogUrl), catalogUrl);
    return rows
        .filter((row) => !bool(row, "IsPrivate"))
        .map(toTableSummary)
        .sort((a, b) => a.displayName.localeCompare(b.displayName, "de") || a.logicalName.localeCompare(b.logicalName));
}
