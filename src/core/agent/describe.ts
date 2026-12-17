/**
 * Metadata for an AI: which tables exist and what a card of a table can be filled with. Logical
 * names everywhere, because those are what a plan refers to. Lookups are listed apart from the
 * columns since a plan binds them with edges.
 */
import { isLookupRequired, isRequired, loadTableCatalog, loadTableDetail, searchTables, type ColumnInfo, type TableDetail } from "../metadata";
import { editableKind, statusChoices } from "../plan";
import type { DataverseClient } from "../ports";

const DEFAULT_TABLE_LIMIT = 25;
/** Each table costs about 18 metadata requests, so a call may ask for a handful at most. */
const MAX_DESCRIBED_TABLES = 8;
/** A long-grown table has well over a hundred columns; an AI asks for the rest with a filter. */
const MAX_DESCRIBED_COLUMNS = 60;
/** Enough to pick a value from; the rest is counted in optionCount. */
const MAX_DESCRIBED_OPTIONS = 25;

interface TableMatch {
    name: string;
    displayName: string;
    primaryNameColumn: string | null;
    custom: boolean;
    activity: boolean;
}

interface TableList {
    tables: TableMatch[];
    /** True when more tables matched than were listed. */
    truncated: boolean;
}

/** Tables by display or logical name, best match first. Helper tables of N:N relationships are left out. */
export async function findTables(client: DataverseClient, request: { search?: string; limit?: number }): Promise<TableList> {
    const limit = Math.max(1, request.limit ?? DEFAULT_TABLE_LIMIT);
    const catalog = await loadTableCatalog(client);
    const matches = searchTables(
        catalog.filter((t) => !t.isIntersect),
        request.search ?? "",
    );
    return {
        tables: matches.slice(0, limit).map((t) => ({
            name: t.logicalName,
            displayName: t.displayName,
            primaryNameColumn: t.primaryNameColumn,
            custom: t.isCustom,
            activity: t.isActivity,
        })),
        truncated: matches.length > limit,
    };
}

interface ColumnDescription {
    name: string;
    displayName: string;
    type: ColumnInfo["type"];
    /** Dataverse needs a value; the generator fills it when the plan does not. */
    required: boolean;
    maxLength?: number;
    min?: number;
    max?: number;
    /** For choice, multi-select and yes/no columns: the values a plan may use (a multi-select column takes several, as a text "100000000,100000002"). */
    options?: Array<{ value: number | boolean; label: string }>;
    /** Only when a choice has more options than are listed. */
    optionCount?: number;
    /** For dates: how a fixed value is written. */
    format?: string;
}

interface LookupDescription {
    column: string;
    displayName: string;
    /** A card of this table needs an edge for it. */
    required: boolean;
    /** Tables the lookup may point to. */
    targets: string[];
}

interface StatusDescription {
    state: number;
    stateLabel: string;
    reason: number;
    reasonLabel: string;
}

interface TableDescription {
    name: string;
    displayName: string;
    primaryNameColumn: string | null;
    /** Required columns first, at most MAX_DESCRIBED_COLUMNS. */
    columns: ColumnDescription[];
    /** How many settable columns match, whether listed or not. */
    columnCount: number;
    columnsTruncated: boolean;
    lookups: LookupDescription[];
    /** Many-to-many relationships: a plan links cards of this table and the other table through the relationship (see associations). */
    manyToMany: Array<{ relationship: string; otherTable: string }>;
    statuses: StatusDescription[];
}

function describeColumn(column: ColumnInfo): ColumnDescription {
    const base = { name: column.logicalName, displayName: column.displayName, type: column.type, required: isRequired(column) };
    switch (column.type) {
        case "text":
        case "memo":
            return column.maxLength === null ? base : { ...base, maxLength: column.maxLength };
        case "integer":
        case "bigint":
        case "decimal":
        case "double":
        case "money":
            return { ...base, ...(column.min === null ? {} : { min: column.min }), ...(column.max === null ? {} : { max: column.max }) };
        case "boolean":
            return {
                ...base,
                options: [
                    { value: true, label: column.trueOption.label },
                    { value: false, label: column.falseOption.label },
                ],
            };
        case "choice":
        case "choices": {
            const options = column.options.map((o) => ({ value: o.value, label: o.label }));
            return options.length > MAX_DESCRIBED_OPTIONS
                ? { ...base, options: options.slice(0, MAX_DESCRIBED_OPTIONS), optionCount: options.length }
                : { ...base, options };
        }
        case "datetime":
            return { ...base, format: column.dateOnly ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:mm" };
        default:
            return base;
    }
}

/** The settable columns matching the filter (a text in the logical or display name), required ones first. */
function selectColumns(columns: readonly ColumnInfo[], filter: string | undefined): ColumnInfo[] {
    const needle = filter?.trim().toLowerCase() ?? "";
    const matchesFilter = (c: ColumnInfo) => c.logicalName.toLowerCase().includes(needle) || c.displayName.toLowerCase().includes(needle);
    const matching = columns.filter((c) => editableKind(c) !== null && matchesFilter(c));
    return [...matching.filter(isRequired), ...matching.filter((c) => !isRequired(c))];
}

function describeTable(detail: TableDetail, columnFilter: string | undefined): TableDescription {
    const columns = selectColumns(detail.columns, columnFilter);
    return {
        name: detail.table.logicalName,
        displayName: detail.table.displayName,
        primaryNameColumn: detail.table.primaryNameColumn,
        columns: columns.slice(0, MAX_DESCRIBED_COLUMNS).map(describeColumn),
        columnCount: columns.length,
        columnsTruncated: columns.length > MAX_DESCRIBED_COLUMNS,
        lookups: detail.lookups.map((l) => ({
            column: l.column,
            displayName: l.displayName,
            required: isLookupRequired(l),
            targets: l.targets.map((t) => t.table),
        })),
        manyToMany: detail.manyToMany.map(({ relationship, otherTable }) => ({ relationship, otherTable })),
        statuses: statusChoices(detail.columns).map(({ state, stateLabel, reason, reasonLabel }) => ({ state, stateLabel, reason, reasonLabel })),
    };
}

interface TableDescriptions {
    tables: TableDescription[];
    /** Tables that could not be described, with the reason, so one wrong name does not hide the others. */
    unavailable: Array<{ table: string; message: string }>;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function describeTables(client: DataverseClient, names: readonly string[], options: { columns?: string } = {}): Promise<TableDescriptions> {
    const wanted = [...new Set(names)];
    const asked = wanted.slice(0, MAX_DESCRIBED_TABLES);
    const results = await Promise.allSettled(asked.map((name) => loadTableDetail(client, name)));
    const tables: TableDescription[] = [];
    const unavailable: TableDescriptions["unavailable"] = [];
    results.forEach((result, i) => {
        if (result.status === "fulfilled") tables.push(describeTable(result.value, options.columns));
        else unavailable.push({ table: asked[i] ?? "", message: `Table "${asked[i] ?? ""}" could not be described: ${errorText(result.reason)}` });
    });
    for (const table of wanted.slice(MAX_DESCRIBED_TABLES)) {
        unavailable.push({ table, message: `Not described: ask for at most ${String(MAX_DESCRIBED_TABLES)} tables per call.` });
    }
    return { tables, unavailable };
}
