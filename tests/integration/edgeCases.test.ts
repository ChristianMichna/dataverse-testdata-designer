/**
 * Edge-case mode: columns without a setting get the values at their limits, taken from the column's metadata,
 * record by record in turn. What the user set stays, and with the mode off nothing changes.
 */
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { previewRun } from "../../src/core/generate";
import { edgeValue } from "../../src/core/generate/edgeValues";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import { addNode, setCount, setEdgeCases, setField, type Scenario } from "../../src/core/plan";
import { parseCollection, serializeCollection } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");
const options = { seed: 5, now };

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "account", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

const planOf = (table: string, count: number, edge: boolean): Scenario =>
    setEdgeCases(setCount(addNode({ ...emptyPlan() }, table, { x: 0, y: 0 }).scenario, "n1", count), edge);
function emptyPlan(): Scenario {
    return { id: "s1", name: "Plan", nodes: [], edges: [] };
}
const records = (table: string, count: number, edge: boolean) => previewRun(planOf(table, count, edge), tables, options).records;
const column = (table: string, name: string): ColumnInfo => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`no column ${name}`);
    return found;
};

describe("edge cases", () => {
    it("is off by default: a plan that never heard of it gives the records it always gave", () => {
        const never = setCount(addNode(emptyPlan(), "contact", { x: 0, y: 0 }).scenario, "n1", 6);
        expect(never).not.toHaveProperty("edgeCases");
        expect(previewRun(setEdgeCases(never, false), tables, options)).toEqual(previewRun(never, tables, options));
        // Only required columns and the prefix column are filled without edge cases.
        expect(Object.keys(previewRun(never, tables, options).records[0]?.values ?? {}).length).toBeLessThan(
            Object.keys(records("contact", 6, true)[0]?.values ?? {}).length,
        );
    });

    it("fills the text columns to their limits and with awkward characters, in turn", () => {
        const all = records("contact", 12, true);
        const first = column("contact", "firstname");
        const max = first.type === "text" ? first.maxLength : null;
        const texts = all.map((r) => r.values.firstname).filter((v): v is string => typeof v === "string");
        expect(max).not.toBeNull();
        expect(texts.some((t) => t.length === max)).toBe(true);
        expect(texts.some((t) => /[😀🚀]/u.test(t))).toBe(true);
        expect(texts.some((t) => t.includes("<b>"))).toBe(true);
        expect(texts.some((t) => t !== t.trim())).toBe(true);
    });

    it("leaves an optional column empty in its turn, never a required one", () => {
        const all = records("contact", 14, true);
        expect(all.some((r) => !("firstname" in r.values))).toBe(true);
        // The last name is required and carries the run prefix: filled in every record.
        expect(all.every((r) => typeof r.values.lastname === "string")).toBe(true);
    });

    it("keeps what the user set", () => {
        const base = planOf("contact", 4, true);
        const detail = tables.contact;
        if (!detail) throw new Error("no contact");
        const set = setField(base, "n1", column("contact", "firstname"), { kind: "fixed", value: "Erika" });
        if (!set.ok) throw new Error(set.error);
        const all = previewRun(set.scenario, tables, options).records;
        expect(all.map((r) => r.values.firstname)).toEqual(["Erika", "Erika", "Erika", "Erika"]);
    });

    it("keeps the run prefix on the primary name and the whole value inside the column", () => {
        const all = previewRun(planOf("account", 12, true), tables, options);
        const name = column("account", "name");
        const max = name.type === "text" ? name.maxLength : null;
        for (const record of all.records) {
            const value = record.values.name;
            expect(typeof value === "string" && value.startsWith(`TDG-${all.runId}-`)).toBe(true);
            if (max !== null) expect(String(value).length).toBeLessThanOrEqual(max);
        }
    });

    it("never goes beyond what the metadata allows, for any record number", () => {
        fc.assert(
            fc.property(fc.integer({ min: 1, max: 40 }), (count) => {
                for (const table of ["contact", "account", "new_anfrage"]) {
                    const detail = tables[table];
                    for (const record of records(table, count, true)) {
                        for (const [name, value] of Object.entries(record.values)) {
                            const c = detail?.columns.find((x) => x.logicalName === name);
                            if (!c) continue;
                            if ((c.type === "text" || c.type === "memo") && c.maxLength !== null) expect(String(value).length).toBeLessThanOrEqual(c.maxLength);
                            if ((c.type === "integer" || c.type === "decimal" || c.type === "money" || c.type === "double") && typeof value === "number") {
                                if (c.min !== null) expect(value).toBeGreaterThanOrEqual(c.min);
                                if (c.max !== null) expect(value).toBeLessThanOrEqual(c.max);
                            }
                            if (c.type === "choice") expect(c.options.map((o) => o.value)).toContain(value);
                        }
                    }
                }
            }),
            { numRuns: 20 },
        );
    });

    it("uses the same values for the same plan, whatever the seed", () => {
        const a = previewRun(planOf("contact", 10, true), tables, { seed: 1, now }).records.map((r) => r.values.firstname);
        const b = previewRun(planOf("contact", 10, true), tables, { seed: 99, now }).records.map((r) => r.values.firstname);
        expect(a).toEqual(b);
    });

    it("is kept in the collection file and left out when off", () => {
        const on = { format: "tdg-collection" as const, version: 1 as const, name: "x", scenarios: [planOf("contact", 1, true)] };
        const text = serializeCollection(on);
        expect(text).toContain('"edgeCases": true');
        const back = parseCollection(text);
        expect(back.ok && back.collection.scenarios[0]?.edgeCases).toBe(true);
        expect(serializeCollection({ ...on, scenarios: [planOf("contact", 1, false)] })).not.toContain("edgeCases");
        expect(parseCollection(text.replace("true", '"yes"')).ok).toBe(false);
    });
});

describe("edge cases and columns the limits do not suit", () => {
    // Found live: a time zone column (a whole number between -1500 and 1500 that only accepts real zone codes) and a
    // deprecated text column refused the extremes, so no record could be created.
    it("sends nothing to a time zone code, a deprecated column or one that is on no form, however wide its range", () => {
        expect(column("contact", "address1_utcoffset")).toMatchObject({ type: "integer", min: -1500, max: 1500, format: "TimeZone" });
        // Each rule alone: deprecated but on a form, and on no form but not deprecated.
        expect(column("contact", "traversedpath")).toMatchObject({ deprecated: true, onForms: true });
        expect(column("contact", "utcconversiontimezonecode")).toMatchObject({ type: "integer", format: "None", deprecated: false, onForms: false });
        for (const record of records("contact", 14, true)) {
            expect(record.values).not.toHaveProperty("address1_utcoffset");
            expect(record.values).not.toHaveProperty("traversedpath");
            expect(record.values).not.toHaveProperty("utcconversiontimezonecode");
        }
    });

    it("gives a required column of that kind its normal value, since it cannot stay empty", () => {
        for (const name of ["address1_utcoffset", "traversedpath", "utcconversiontimezonecode"]) {
            expect(edgeValue(column("contact", name), 1, 0, true), name).toBeNull();
            expect(edgeValue(column("contact", name), 1, 0, false), name).toBeUndefined();
        }
    });

    it("still fills ordinary whole numbers to their limits", () => {
        const numbers = records("account", 8, true).map((r) => r.values.numberofemployees);
        expect(numbers).toContain(0);
        expect(numbers).toContain(1000000000);
    });

    it("keeps what the user set on such a column", () => {
        const set = setField(planOf("contact", 2, true), "n1", column("contact", "address1_utcoffset"), { kind: "fixed", value: 85 });
        if (!set.ok) throw new Error(set.error);
        expect(previewRun(set.scenario, tables, options).records.map((r) => r.values.address1_utcoffset)).toEqual([85, 85]);
    });
});
