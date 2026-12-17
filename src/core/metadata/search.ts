import type { ColumnInfo, TableSummary } from "./model";

/** Lower case without accents and with ß as ss, so "uberg" finds "Übergabe" and "STRASSE" finds "Straße". */
function fold(text: string): string {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss");
}

/**
 * The folded names of each table, kept as long as the table lives. A catalog has thousands of tables and every
 * keystroke searches all of them; folding (Unicode normalising) is the costly part. Catalog entries are never
 * changed after loading, so their folded names stay valid.
 */
const foldedTableNames = new WeakMap<TableSummary, readonly string[]>();

function foldedTableNamesOf(table: TableSummary): readonly string[] {
    let folded = foldedTableNames.get(table);
    if (!folded) {
        folded = [table.displayName, table.logicalName, table.schemaName].map(fold);
        foldedTableNames.set(table, folded);
    }
    return folded;
}

/** Lower is better. Null means no match. `fields` are folded already. */
function rank(fields: readonly string[], q: string): number | null {
    if (fields.some((f) => f === q)) return 0;
    if (fields.some((f) => f.startsWith(q))) return 1;
    if (fields.some((f) => f.split(/[\s_\-.]+/).some((w) => w.startsWith(q)))) return 2;
    if (fields.some((f) => f.includes(q))) return 3;
    return null;
}

/**
 * Filters and orders items by their folded names. Exact matches come first, then prefixes, then
 * word prefixes, then any substring. Within a rank the original order is kept. An empty
 * query returns the items unchanged.
 */
function searchFolded<T>(items: readonly T[], query: string, foldedNamesOf: (item: T) => readonly string[]): T[] {
    const q = fold(query.trim());
    if (!q) return [...items];
    return items
        .map((item, index) => ({ item, index, score: rank(foldedNamesOf(item), q) }))
        .filter((x): x is { item: T; index: number; score: number } => x.score !== null)
        .sort((a, b) => a.score - b.score || a.index - b.index)
        .map((x) => x.item);
}

/** Same ordering for any list of items; the names are folded on every call, so use it for short lists. */
export function searchByName<T>(items: readonly T[], query: string, namesOf: (item: T) => readonly string[]): T[] {
    return searchFolded(items, query, (item) => namesOf(item).map(fold));
}

/** The explorer search box: display name, logical name and schema name. */
export function searchTables(catalog: readonly TableSummary[], query: string): TableSummary[] {
    return searchFolded(catalog, query, foldedTableNamesOf);
}

/** The column search in the columns tab: display name and logical name. */
export function searchColumns(columns: readonly ColumnInfo[], query: string): ColumnInfo[] {
    return searchByName(columns, query, (c) => [c.displayName, c.logicalName]);
}
