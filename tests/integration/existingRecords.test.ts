/**
 * A card can stand for a record that already exists in the environment (a price list, a currency, a
 * business unit): the plan names it by a column and a value, the run looks it up first and binds the
 * records it creates to it. Nothing is created or cleaned up for such a card.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    cleanupQueries,
    connect,
    createCollection,
    emptyScenario,
    markExisting,
    parseCollection,
    serializeCollection,
    setCount,
    setExistingFilter,
    setScale,
    setField,
    setStatus,
    totalRecords,
    validateScenario,
    type Scenario,
} from "../../src/core/plan";
import { executeRun, type RunEvent } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["pricelevel", "quote"]) tables[table] = await loadTableDetail(client, table);
});

const column = (table: string, name: string): ColumnInfo => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** Three quotes that use the price list called `listName` (none: not chosen yet), which already exists in the environment. */
function quotes(listName: string | null = "Standardpreisliste"): Scenario {
    let s = addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario;
    s = ok(markExisting(s, "n1", true));
    if (listName !== null) s = ok(setExistingFilter(s, "n1", column("pricelevel", "name"), listName));
    s = setCount(addNode(s, "quote", { x: 300, y: 0 }).scenario, "n2", 3);
    return ok(connect(s, { from: "n2", column: "pricelevelid", to: "n1" }, tables.quote?.lookups ?? []));
}

async function run(scenario: Scenario) {
    const writer = createFakeDataverseWriter();
    const events: RunEvent[] = [];
    const result = await executeRun(scenario, tables, writer, { seed: 7, now, client: createFakeDataverseClient(), onEvent: (e) => events.push(e) });
    return { result, events, writer };
}

describe("a card for an existing record", () => {
    it("creates nothing for the card, and the records pointing to it count as before", () => {
        const s = quotes();
        expect(totalRecords(s)).toBe(3);
        const { records } = previewRun(s, tables, { seed: 1, now });
        expect(records.map((r) => r.nodeId)).toEqual(["n2", "n2", "n2"]);
        expect(records.map((r) => r.links.pricelevelid)).toEqual([
            { nodeId: "n1", number: 1 },
            { nodeId: "n1", number: 1 },
            { nodeId: "n1", number: 1 },
        ]);
    });

    it("is left out of the cleanup, because the tool never created it", () => {
        expect(cleanupQueries(quotes(), tables, "ABCDE").map((q) => q.table)).toEqual(["quote"]);
    });

    it("takes no lookups, values, status or count of its own", () => {
        const s = quotes();
        expect(connect(s, { from: "n1", column: "transactioncurrencyid", to: "n2" }, tables.pricelevel?.lookups ?? [])).toMatchObject({ ok: false });
        expect(setField(s, "n1", column("pricelevel", "name"), { kind: "generated" })).toEqual({ ok: false, error: "existing-record" });
        expect(setStatus(s, "n1", { state: 0, reason: 100001 }, tables.pricelevel?.columns ?? [])).toEqual({ ok: false, error: "existing-record" });
        expect(setCount(s, "n1", 5).nodes[0]?.count).toBe(1);
    });

    it("cannot be switched on for a card whose lookups are bound, and starts a normal card again when switched off", () => {
        let s = setCount(addNode(emptyScenario(), "quote", { x: 0, y: 0 }).scenario, "n1", 2);
        s = addNode(s, "pricelevel", { x: 0, y: 0 }).scenario;
        s = ok(connect(s, { from: "n1", column: "pricelevelid", to: "n2" }, tables.quote?.lookups ?? []));
        expect(markExisting(s, "n1", true)).toEqual({ ok: false, error: "has-lookups" });
        const on = ok(markExisting(quotes(), "n1", true));
        expect(ok(markExisting(on, "n1", false)).nodes[0]).toMatchObject({ count: 1, fields: {}, status: null });
        expect(ok(markExisting(on, "n1", false)).nodes[0]).not.toHaveProperty("existing");
    });

    it("only filters by a column that holds a text, number, yes/no or choice that fits", () => {
        const s = ok(markExisting(addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario, "n1", true));
        expect(setExistingFilter(s, "n1", column("pricelevel", "begindate"), "2026-01-01")).toEqual({ ok: false, error: "not-editable" });
        expect(setExistingFilter(s, "n1", column("pricelevel", "name"), 5)).toEqual({ ok: false, error: "invalid-value" });
        expect(setExistingFilter(emptyScenario(), "n1", column("pricelevel", "name"), "x")).toEqual({ ok: false, error: "unknown-node" });
        const plain = addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario;
        expect(setExistingFilter(plain, "n1", column("pricelevel", "name"), "x")).toEqual({ ok: false, error: "not-existing-record" });
    });

    it("is incomplete until it names a column and a value, and is checked against the metadata like any card", () => {
        const empty = ok(markExisting(addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario, "n1", true));
        expect(validateScenario(empty, tables, []).map((i) => i.code)).toEqual(["existing-incomplete"]);
        expect(validateScenario(quotes(), tables, [])).toEqual([]);
        const foreign = { ...quotes(), nodes: quotes().nodes.map((n) => (n.id === "n1" ? { ...n, existing: { column: "gone", value: "x" } } : n)) };
        expect(validateScenario(foreign, tables, [])).toEqual([{ nodeId: "n1", code: "unknown-column", column: "gone" }]);
    });
});

describe("an existing card next to the other plan rules", () => {
    it("stays one record when the plan is scaled, and the quotes pointing to it grow by the factor", () => {
        const scaled = setScale(quotes(), 5);
        expect(totalRecords(scaled)).toBe(15);
        expect(previewRun(scaled, tables, { seed: 1, now }).records.every((r) => r.links.pricelevelid?.number === 1)).toBe(true);
    });

    it("hands the one record to every quote in turn when the link assigns instead of creating per parent", () => {
        const s = { ...quotes(), edges: quotes().edges.map((e) => ({ ...e, mode: "assign" as const })) };
        const { records } = previewRun(s, tables, { seed: 1, now });
        expect(records).toHaveLength(3);
        expect(records.map((r) => r.links.pricelevelid?.number)).toEqual([1, 1, 1]);
    });

    it("still cleans up the created records of a table that is also used as an existing card", () => {
        let s = quotes();
        s = setCount(addNode(s, "pricelevel", { x: 0, y: 200 }).scenario, "n3", 2);
        expect(cleanupQueries(s, tables, "ABCDE").map((q) => q.table)).toEqual(["quote", "pricelevel"]);
        expect(previewRun(s, tables, { seed: 1, now }).records.filter((r) => r.nodeId === "n3")).toHaveLength(2);
    });

    it("refuses a file or an AI plan that finds the record by a column that cannot be searched", () => {
        const dateColumn = { ...quotes(), nodes: quotes().nodes.map((n) => (n.id === "n1" ? { ...n, existing: { column: "begindate", value: "today" } } : n)) };
        expect(validateScenario(dateColumn, tables, []).map((i) => i.code)).toEqual(["invalid-value"]);
    });
});

describe("running a plan with an existing record", () => {
    it("cannot look a record up without a connection and creates nothing", async () => {
        const writer = createFakeDataverseWriter();
        const result = await executeRun(quotes(), tables, writer, { seed: 1, now });
        expect(result).toMatchObject({ created: 0, failed: 1 });
        expect(writer.requests).toEqual([]);
    });

    it("binds the new records to the record it finds and creates only the other cards", async () => {
        const { result, writer } = await run(quotes());
        expect(result).toMatchObject({ created: 3, failed: 0, skipped: 0 });
        // Only the quotes are created, all in one request.
        expect(writer.requests.map((r) => [r.method, r.table, r.size])).toEqual([["createMany", "quote", 3]]);
        const bound = [...writer.records.values()].map((r) => r.values["pricelevelid@odata.bind"]);
        expect(new Set(bound).size).toBe(1);
        expect(String(bound[0])).toMatch(/^\/pricelevels\(00000000-0000-4000-8000-0000000000a1\)$/);
    });

    it("finds the record whatever the case, and takes a name with a quote", async () => {
        expect((await run(quotes("STANDARDPREISLISTE"))).result.created).toBe(3);
        expect((await run(quotes("O'Brien's Preise"))).result.created).toBe(3);
    });

    it("stops before it creates anything when the record is not there, and says which one", async () => {
        const { result, events, writer } = await run(quotes("Gibt es nicht"));
        expect(writer.requests).toEqual([]);
        expect(result).toMatchObject({ created: 0, failed: 1 });
        expect(events).toEqual([expect.objectContaining({ outcome: "failed", nodeId: "n1", message: expect.stringContaining("Gibt es nicht") as string })]);
    });

    it("stops the same way when the plan does not say which record", async () => {
        const { result, writer } = await run(quotes(null));
        expect(writer.requests).toEqual([]);
        expect(result).toMatchObject({ created: 0, failed: 1 });
    });

    it("is saved with the collection and read back the same; an inconsistent file is refused", () => {
        const parsed = parseCollection(serializeCollection(createCollection("c", [quotes()])));
        expect(parsed.ok && parsed.collection.scenarios[0]).toEqual(quotes());
        const file = JSON.parse(serializeCollection(createCollection("c", [quotes()]))) as { scenarios: Array<{ nodes: Array<Record<string, unknown>> }> };
        const node = file.scenarios[0]?.nodes[0] ?? {};
        for (const bad of [
            { count: 4 },
            { fields: { name: { kind: "generated" } } },
            { status: { state: 0, reason: 1 } },
            { existing: { column: 3, value: "x" } },
        ]) {
            file.scenarios[0]!.nodes[0] = { ...node, ...bad };
            expect(parseCollection(JSON.stringify(file)), JSON.stringify(bad)).toMatchObject({ ok: false, error: "invalid-content" });
        }
    });
});
