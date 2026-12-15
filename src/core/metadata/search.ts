import type { TableSummary } from "./model";

/** Lower case without accents and with ß as ss, so "uberg" finds "Übergabe" and "STRASSE" finds "Straße". */
function fold(text: string): string {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss");
}

/** Lower is better. Null means no match. */
function rank(table: TableSummary, q: string): number | null {
    const fields = [fold(table.displayName), fold(table.logicalName), fold(table.schemaName)];
    if (fields.some((f) => f === q)) return 0;
    if (fields.some((f) => f.startsWith(q))) return 1;
    if (fields.some((f) => f.split(/[\s_\-.]+/).some((w) => w.startsWith(q)))) return 2;
    if (fields.some((f) => f.includes(q))) return 3;
    return null;
}

/**
 * Filters and orders tables for the explorer search box. Exact matches come first, then
 * prefixes, then word prefixes, then any substring. Within a rank the catalog order
 * (display name) is kept. An empty query returns the catalog unchanged.
 */
export function searchTables(catalog: readonly TableSummary[], query: string): TableSummary[] {
    const q = fold(query.trim());
    if (!q) return [...catalog];
    return catalog
        .map((table, index) => ({ table, index, score: rank(table, q) }))
        .filter((x): x is { table: TableSummary; index: number; score: number } => x.score !== null)
        .sort((a, b) => a.score - b.score || a.index - b.index)
        .map((x) => x.table);
}
