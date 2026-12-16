import type { ColumnInfo, TableSummary } from "./model";

/** Lower case without accents and with ß as ss, so "uberg" finds "Übergabe" and "STRASSE" finds "Straße". */
function fold(text: string): string {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss");
}

/**
 * The folded names of each item, kept as long as the item lives. A catalog has thousands of tables and every
 * keystroke searches all of them; folding (Unicode normalising) is the costly part. Invariant: an item is always
 * searched with the same `namesOf`, and its names never change (catalog entries and columns are immutable).
 */
const foldedNames = new WeakMap<object, readonly string[]>();

function foldedNamesOf<T extends object>(item: T, namesOf: (item: T) => readonly string[]): readonly string[] {
    let folded = foldedNames.get(item);
    if (!folded) {
        folded = namesOf(item).map(fold);
        foldedNames.set(item, folded);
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
 * Filters and orders items by their names. Exact matches come first, then prefixes, then
 * word prefixes, then any substring. Within a rank the original order is kept. An empty
 * query returns the items unchanged.
 */
function searchByName<T extends object>(items: readonly T[], query: string, namesOf: (item: T) => readonly string[]): T[] {
    const q = fold(query.trim());
    if (!q) return [...items];
    return items
        .map((item, index) => ({ item, index, score: rank(foldedNamesOf(item, namesOf), q) }))
        .filter((x): x is { item: T; index: number; score: number } => x.score !== null)
        .sort((a, b) => a.score - b.score || a.index - b.index)
        .map((x) => x.item);
}

/** The explorer search box: display name, logical name and schema name. */
export function searchTables(catalog: readonly TableSummary[], query: string): TableSummary[] {
    return searchByName(catalog, query, (t) => [t.displayName, t.logicalName, t.schemaName]);
}

/** The column search in the fields tab: display name and logical name. */
export function searchColumns(columns: readonly ColumnInfo[], query: string): ColumnInfo[] {
    return searchByName(columns, query, (c) => [c.displayName, c.logicalName]);
}
