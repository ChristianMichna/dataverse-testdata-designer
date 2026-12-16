import type { DataverseClient } from "../ports";
import type { TableSummary } from "./model";
import { bool, collection, labelReader, str, strOrNull, type LabelReader, type Raw } from "./raw";

const TABLE_PROPERTIES = [
    "MetadataId",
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

export function toTableSummary(raw: Raw, read: LabelReader = labelReader()): TableSummary {
    const logicalName = str(raw, "LogicalName");
    return {
        metadataId: str(raw, "MetadataId"),
        logicalName,
        schemaName: str(raw, "SchemaName") || logicalName,
        displayName: read(raw.DisplayName, logicalName),
        entitySetName: str(raw, "EntitySetName"),
        primaryIdColumn: str(raw, "PrimaryIdAttribute"),
        primaryNameColumn: strOrNull(raw, "PrimaryNameAttribute"),
        isCustom: bool(raw, "IsCustomEntity"),
        isActivity: bool(raw, "IsActivity"),
        isIntersect: bool(raw, "IsIntersect"),
        enforceStateTransitions: bool(raw, "EnforceStateTransitions"),
    };
}

/**
 * All tables a user can work with, sorted by display name. Private tables are left out.
 * Display names are in `languageCode` (see labelReader) when given.
 */
export async function loadTableCatalog(client: DataverseClient, languageCode?: number): Promise<TableSummary[]> {
    const read = labelReader(languageCode);
    const rows = collection(await client.getJson(catalogUrl), catalogUrl);
    return rows
        .filter((row) => !bool(row, "IsPrivate"))
        .map((row) => toTableSummary(row, read))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, "de") || a.logicalName.localeCompare(b.logicalName));
}
