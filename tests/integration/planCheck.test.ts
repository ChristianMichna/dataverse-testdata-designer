/**
 * Checking a plan before anything is created: the order and number of records, and every
 * problem that would make a run fail, against the demo environment's metadata.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, buildPlan, connect, emptyScenario, prefixColumn, setCount, validateScenario, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "account", "new_anfrage", "salesorder", "pricelevel", "systemuser"]) tables[table] = await loadTableDetail(client, table);
});

function build(...specs: Array<[table: string, count: number]>): Scenario {
    return specs.reduce((s, [table, count], i) => setCount(addNode(s, table, { x: i * 300, y: 0 }).scenario, `n${i + 1}`, count), emptyScenario());
}

function link(s: Scenario, from: string, column: string, to: string): Scenario {
    const table = s.nodes.find((n) => n.id === from)?.table ?? "";
    const result = connect(s, { from, column, to }, tables[table]?.lookups ?? []);
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

describe("execution plan", () => {
    it("creates parents first and multiplies counts along per-parent lookups", () => {
        // 2 customers, 3 inquiries per customer, 2 orders per inquiry; the broker is assigned.
        let s = build(["contact", 2], ["contact", 1], ["new_anfrage", 3], ["salesorder", 2]);
        s = link(s, "n3", "new_kundeid", "n1");
        s = link(s, "n3", "new_vermittlerid", "n2");
        s = link(s, "n4", "new_anfrageid", "n3");
        expect(buildPlan(s)).toEqual([
            [
                { nodeId: "n1", table: "contact", total: 2 },
                { nodeId: "n2", table: "contact", total: 1 },
            ],
            [{ nodeId: "n3", table: "new_anfrage", total: 6 }],
            [{ nodeId: "n4", table: "salesorder", total: 12 }],
        ]);
    });
});

describe("validation", () => {
    it("finds nothing wrong in a complete plan", () => {
        let s = build(["contact", 1], ["new_anfrage", 1]);
        s = link(s, "n2", "new_kundeid", "n1");
        expect(validateScenario(s, tables, [])).toEqual([]);
    });

    it("reports required lookups that are not bound, but not the owner", () => {
        const s = build(["new_anfrage", 1], ["salesorder", 1]);
        expect(validateScenario(s, tables, [])).toEqual([
            { nodeId: "n1", code: "required-lookup", column: "new_kundeid" },
            { nodeId: "n2", code: "required-lookup", column: "customerid" },
            { nodeId: "n2", code: "required-lookup", column: "pricelevelid" },
        ]);
    });

    it("reports failed metadata, skips loading tables and reports imported settings the environment does not accept", () => {
        let base = build(["contact", 1], ["new_kampagne", 1], ["new_entwurf", 1], ["new_anfrage", 1]);
        base = link(base, "n4", "new_kundeid", "n1");
        const s: Scenario = {
            ...base,
            nodes: base.nodes.map((n) =>
                n.id === "n1"
                    ? {
                          ...n,
                          fields: { lastname: { kind: "fixed", value: 7 }, new_spitzname: { kind: "fixed", value: "x" } },
                          status: { state: 0, reason: 2 },
                      }
                    : n,
            ),
            edges: [
                ...base.edges,
                { id: "e2", from: "n1", to: "n2", column: "new_altkontaktid", targetTable: "contact", mode: "perParent" },
                // The demo's parentcustomerid points to account or contact, never to a campaign.
                { id: "e3", from: "n1", to: "n2", column: "parentcustomerid", targetTable: "new_kampagne", mode: "assign" },
            ],
        };
        expect(validateScenario(s, tables, ["new_kampagne"])).toEqual([
            { nodeId: "n1", code: "invalid-value", column: "lastname" },
            { nodeId: "n1", code: "unknown-column", column: "new_spitzname" },
            { nodeId: "n1", code: "invalid-status", column: null },
            { nodeId: "n1", code: "unknown-lookup", column: "new_altkontaktid" },
            { nodeId: "n1", code: "lookup-target", column: "parentcustomerid" },
            { nodeId: "n2", code: "metadata-failed", column: null },
        ]);
    });

    it("reports a pattern that leaves no room for the run prefix at the highest record number", () => {
        let s = build(["contact", 1], ["new_anfrage", 100]);
        s = link(s, "n2", "new_kundeid", "n1");
        const pattern = "x".repeat(188) + " {n}"; // 188 + space + 3 digits = 192; with "TDG-XXXXX-" 202 > 200
        s = { ...s, nodes: s.nodes.map((n) => (n.id === "n2" ? { ...n, fields: { new_name: { kind: "pattern", pattern } } } : n)) };
        expect(validateScenario(s, tables, [])).toEqual([{ nodeId: "n2", code: "prefix-too-long", column: "new_name" }]);
    });
});

describe("size limit", () => {
    it("refuses a card that would create more records than one run can handle, however the counts multiply", () => {
        let s = build(["contact", 1000], ["new_anfrage", 1000], ["salesorder", 1000]);
        s = link(s, "n2", "new_kundeid", "n1");
        s = link(s, "n3", "new_anfrageid", "n2");
        // 1,000 x 1,000 = 1,000,000 inquiries and a billion orders; the first card alone is fine.
        expect(validateScenario(s, tables, []).filter((i) => i.code === "too-many-records")).toEqual([
            { nodeId: "n2", code: "too-many-records", column: null },
            { nodeId: "n3", code: "too-many-records", column: null },
        ]);
    });

    it("allows exactly the limit", () => {
        let s = build(["contact", 100], ["new_anfrage", 100]);
        s = link(s, "n2", "new_kundeid", "n1");
        expect(validateScenario(s, tables, [])).toEqual([]);
    });
});

describe("text length", () => {
    it("checks patterns of every text column with the highest record number", () => {
        let s = build(["contact", 1], ["new_anfrage", 100]);
        s = link(s, "n2", "new_kundeid", "n1");
        // new_beschreibung holds 2000 characters: 1997 + "100" = 2000 fits, 1998 + "100" does not.
        const withPattern = (length: number): Scenario => ({
            ...s,
            nodes: s.nodes.map((n) => (n.id === "n2" ? { ...n, fields: { new_beschreibung: { kind: "pattern", pattern: `${"x".repeat(length)}{n}` } } } : n)),
        });
        expect(validateScenario(withPattern(1997), tables, [])).toEqual([]);
        expect(validateScenario(withPattern(1998), tables, [])).toEqual([{ nodeId: "n2", code: "too-long", column: "new_beschreibung" }]);
    });
});

describe("prefix column", () => {
    it("uses the primary name, else the first writable required text column", () => {
        expect(prefixColumn(tables.account!)).toBe("name");
        // contact.fullname is computed and cannot be written, so the prefix goes into lastname.
        expect(prefixColumn(tables.contact!)).toBe("lastname");
    });

    it("finds no column on a table without writable text", () => {
        expect(prefixColumn(tables.systemuser!)).toBeNull();
    });
});
