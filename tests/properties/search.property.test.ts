/** Invariants of table search over thousands of generated queries and catalogs. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { searchTables } from "../../src/core/metadata";
import type { TableSummary } from "../../src/core/metadata";

const word = fc.stringMatching(/^[a-zäöüß_]{1,12}$/);

const tableArb = fc.record({ logical: word, display: fc.oneof(word, fc.constantFrom("Kontakt", "Auftrag", "Übergeordnete Firma", "Anfrage-Produkt")) });

const catalogArb = fc.uniqueArray(tableArb, { selector: (t) => t.logical, minLength: 1, maxLength: 30 }).map((list) =>
    list.map((t): TableSummary => ({
        metadataId: `id-${t.logical}`,
        logicalName: t.logical,
        schemaName: t.logical,
        displayName: t.display,
        entitySetName: `${t.logical}s`,
        primaryIdColumn: `${t.logical}id`,
        primaryNameColumn: "name",
        isCustom: false,
        isActivity: false,
        isIntersect: false,
        enforceStateTransitions: false,
    })),
);

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss");

describe("searchTables properties", () => {
    it("only returns catalog tables that contain the query, each once", () => {
        fc.assert(
            fc.property(catalogArb, fc.string({ maxLength: 6 }), (catalog, query) => {
                const result = searchTables(catalog, query);
                expect(new Set(result).size).toBe(result.length);
                for (const t of result) {
                    expect(catalog).toContain(t);
                    if (query.trim()) expect([t.displayName, t.logicalName, t.schemaName].some((f) => fold(f).includes(fold(query.trim())))).toBe(true);
                }
            }),
        );
    });

    it("puts the table whose logical name is the query first", () => {
        fc.assert(
            fc.property(catalogArb, fc.nat(), (catalog, pick) => {
                const target = catalog[pick % catalog.length];
                if (!target) return;
                const first = searchTables(catalog, target.logicalName)[0];
                expect(first && [first.logicalName, first.displayName].map(fold)).toContain(fold(target.logicalName));
            }),
        );
    });

    it("does not care about letter case", () => {
        fc.assert(
            fc.property(catalogArb, word, (catalog, query) => {
                expect(searchTables(catalog, query.toUpperCase())).toEqual(searchTables(catalog, query));
            }),
        );
    });
});
