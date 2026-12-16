/** Generated values always fit the column metadata, for every column of the demo tables and any seed. */
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { previewRun } from "../../src/core/generate";
import { loadTableCatalog, loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, editableKind, emptyScenario, fitsColumn, setCount } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of await loadTableCatalog(client)) tables[table.logicalName] = await loadTableDetail(client, table.logicalName);
});

describe("generator properties", () => {
    it("only produces values the column can hold, prefix included", () => {
        fc.assert(
            fc.property(fc.constantFrom(...Object.keys(tables)), fc.integer(), fc.integer({ min: 1, max: 30 }), (table, seed, count) => {
                const s = setCount(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, "n1", count);
                const detail = tables[table]!;
                for (const record of previewRun(s, tables, { seed, now: new Date("2026-12-16T09:00:00Z") }).records) {
                    for (const [name, value] of Object.entries(record.values)) {
                        const column = detail.columns.find((c) => c.logicalName === name)!;
                        expect(editableKind(column), name).not.toBeNull();
                        expect(fitsColumn(column, { kind: "fixed", value }), `${table}.${name} = ${String(value)}`).toBe(true);
                    }
                }
            }),
            { numRuns: 200 },
        );
    });
});
