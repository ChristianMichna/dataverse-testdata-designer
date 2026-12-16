/** The stored library reads back exactly what was written, whatever the names and entries are. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildLibrary, parseLibrary, searchLibrary, type LibraryEntry } from "../../src/core/library";
import { createCollection, emptyScenario } from "../../src/core/plan";

const entryArb = fc.record({
    id: fc.stringMatching(/^[a-z0-9]{4,12}$/),
    savedAt: fc.date({ min: new Date("2020-01-01"), max: new Date("2040-01-01"), noInvalidDate: true }).map((d) => d.toISOString()),
    name: fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim() !== ""),
});

const entriesArb = fc
    .uniqueArray(entryArb, { selector: (e) => e.id, maxLength: 20 })
    .map((list): LibraryEntry[] => list.map((e) => ({ id: e.id, savedAt: e.savedAt, collection: createCollection(e.name, [emptyScenario("S")]) })));

describe("library properties", () => {
    it("reads back what it wrote, in the same order", () => {
        fc.assert(
            fc.property(entriesArb, fc.array(fc.jsonValue(), { maxLength: 3 }), (entries, damaged) => {
                // Stored values go through JSON in every host.
                const stored = JSON.parse(JSON.stringify(buildLibrary(entries, damaged))) as unknown;
                const read = parseLibrary(stored);
                expect(read.ok).toBe(true);
                if (!read.ok) return;
                expect(read.entries).toEqual(entries);
                // A value that happens to be a valid entry is read as one; every other stays damaged and is kept.
                expect(read.entries.length + read.damaged.length).toBe(entries.length + damaged.length);
            }),
        );
    });

    it("finds every entry by its own name", () => {
        fc.assert(
            fc.property(entriesArb, (entries) => {
                for (const entry of entries) {
                    expect(searchLibrary(entries, entry.collection.name.trim()).map((e) => e.id)).toContain(entry.id);
                }
            }),
        );
    });
});
