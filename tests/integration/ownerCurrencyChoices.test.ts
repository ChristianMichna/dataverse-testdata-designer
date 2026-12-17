/**
 * Columns that took no value before: several options at once (multi-select), the owner of a record and its
 * currency. An owner or a currency is a lookup to a record that already exists in the environment (a user, a
 * team, a currency), so a card for that existing record is bound to it; a multi-select column is typed as
 * the labels of its options.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    canFindBy,
    connect,
    editableKind,
    emptyScenario,
    fitsColumn,
    markExisting,
    parseSetting,
    setCount,
    setExistingFilter,
    setField,
    validateScenario,
    type CommandResult,
    type Scenario,
} from "../../src/core/plan";
import { executeRun } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage", "systemuser", "team", "transactioncurrency"])
        tables[table] = await loadTableDetail(client, table);
});

const column = (table: string, name: string): ColumnInfo => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

const ok = (result: CommandResult): Scenario => {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
};

const valuesOf = (s: Scenario, name: string, seed = 1) => previewRun(s, tables, { seed, now }).records.map((r) => r.values[name]);

describe("a multi-select column", () => {
    let interessen: ColumnInfo;
    beforeAll(() => {
        interessen = column("new_anfrage", "new_interessen");
    });

    it("takes values, and is typed as the labels of its options", () => {
        expect(editableKind(interessen)).toBe("choices");
        expect(parseSetting(interessen, "Beratung; Schulung")).toEqual({ kind: "fixed", value: "100000000,100000002" });
        expect(parseSetting(interessen, "wartung")).toEqual({ kind: "fixed", value: "100000001" });
        expect(parseSetting(interessen, "100000001, 100000002")).toEqual({ kind: "fixed", value: "100000001,100000002" });
        // Not an option: stays as typed, and the plan flags it.
        const unknown = parseSetting(interessen, "Beratung; Nichts");
        expect(unknown).toEqual({ kind: "fixed", value: "Beratung; Nichts" });
        expect(fitsColumn(interessen, unknown ?? { kind: "generated" })).toBe(false);
    });

    it("accepts each option once, and nothing else", () => {
        const fits = (value: string) => fitsColumn(interessen, { kind: "fixed", value });
        expect(fits("100000000")).toBe(true);
        expect(fits("100000000,100000002")).toBe(true);
        expect(fits("100000000,100000000")).toBe(false);
        expect(fits("100000009")).toBe(false);
        expect(fits("")).toBe(false);
    });

    it("takes one option as a number from a file or an AI and writes it as the text Dataverse expects", async () => {
        expect(fitsColumn(interessen, { kind: "fixed", value: 100000001 })).toBe(true);
        let s = addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario;
        s = ok(setField(s, "n1", interessen, { kind: "fixed", value: 100000001 }));
        expect(valuesOf(s, "new_interessen")).toEqual(["100000001"]);
        const list = ok(setField(s, "n1", interessen, { kind: "list", items: [{ value: 100000002, weight: 1 }] }));
        expect(valuesOf(list, "new_interessen")).toEqual(["100000002"]);
        // The environment refuses a number, so what is written must be the text.
        await expect(createFakeDataverseWriter().create("new_anfrage", { new_name: "x", new_interessen: 100000001 })).rejects.toThrow(/multi-select/);
    });

    it("is generated as a non-empty set of options, the same for the same seed", () => {
        let s = setCount(addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario, "n1", 40);
        s = ok(setField(s, "n1", interessen, { kind: "generated" }));
        const values = valuesOf(s, "new_interessen").map(String);
        expect(values.every((v) => v !== "" && v.split(",").every((p) => ["100000000", "100000001", "100000002"].includes(p)))).toBe(true);
        expect(values.every((v) => new Set(v.split(",")).size === v.split(",").length)).toBe(true);
        expect(new Set(values).size).toBeGreaterThan(2);
        expect(valuesOf(s, "new_interessen", 9)).toEqual(valuesOf(s, "new_interessen", 9));
    });

    it("is written as the comma-separated values Dataverse expects", async () => {
        let s = addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario;
        s = ok(setField(s, "n1", interessen, { kind: "fixed", value: "100000000,100000002" }));
        s = ok(connect(addNode(s, "contact", { x: 0, y: 100 }).scenario, { from: "n1", column: "new_kundeid", to: "n2" }, tables.new_anfrage?.lookups ?? []));
        const writer = createFakeDataverseWriter();
        await executeRun(s, tables, writer, { seed: 1, now });
        expect(writer.requests.find((r) => r.table === "new_anfrage")?.values.new_interessen).toBe("100000000,100000002");
    });
});

describe("the owner and the currency of a record", () => {
    /** An account bound to the existing record of `table` found by `by` = `value`, through the lookup `lookup`. */
    function accountWith(table: string, by: string, value: string, lookup: string): Scenario {
        let s = ok(markExisting(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, "n1", true));
        s = ok(setExistingFilter(s, "n1", column(table, by), value));
        s = addNode(s, "account", { x: 300, y: 0 }).scenario;
        s = ok(setField(s, "n2", column("account", "revenue"), { kind: "fixed", value: 1000 }));
        return ok(connect(s, { from: "n2", column: lookup, to: "n1" }, tables.account?.lookups ?? []));
    }

    async function run(s: Scenario) {
        const writer = createFakeDataverseWriter();
        const result = await executeRun(s, tables, writer, { seed: 1, now, client: createFakeDataverseClient() });
        return { result, writer };
    }

    it("finds a user by the name even though the name cannot be written", () => {
        expect(editableKind(column("systemuser", "fullname"))).toBeNull();
        expect(canFindBy(column("systemuser", "fullname"))).toBe(true);
    });

    it("makes a user the owner of the records", async () => {
        const s = accountWith("systemuser", "fullname", "Anna Admin", "ownerid");
        expect(validateScenario(s, tables, [])).toEqual([]);
        const { result, writer } = await run(s);
        expect(result).toMatchObject({ created: 1, failed: 0 });
        expect(writer.requests[0]?.values["ownerid@odata.bind"]).toBe("/systemusers(00000000-0000-4000-8000-0000000000b1)");
    });

    it("makes a team the owner of the records", async () => {
        const { result, writer } = await run(accountWith("team", "name", "Vertrieb", "ownerid"));
        expect(result).toMatchObject({ created: 1, failed: 0 });
        expect(writer.requests[0]?.values["ownerid@odata.bind"]).toBe("/teams(00000000-0000-4000-8000-0000000000c1)");
    });

    it("sets the currency of the money columns", async () => {
        const { result, writer } = await run(accountWith("transactioncurrency", "isocurrencycode", "EUR", "transactioncurrencyid"));
        expect(result).toMatchObject({ created: 1, failed: 0 });
        expect(writer.requests[0]?.values["transactioncurrencyid@odata.bind"]).toBe("/transactioncurrencies(00000000-0000-4000-8000-0000000000d1)");
    });

    it("is refused by the environment when the owner is not a user or a team, or a currency is not a currency", async () => {
        const writer = createFakeDataverseWriter();
        await expect(writer.create("account", { name: "x", "ownerid@odata.bind": "/accounts(00000000-0000-4000-8000-0000000000b1)" })).rejects.toThrow(
            /user|systemuser/,
        );
        await expect(
            writer.create("account", { name: "x", "transactioncurrencyid@odata.bind": "/systemusers(00000000-0000-4000-8000-0000000000b1)" }),
        ).rejects.toThrow(/transactioncurrency/);
        await expect(writer.create("account", { name: "x", "ownerid@odata.bind": "/systemusers(00000000-0000-4000-8000-0000000000b1)" })).resolves.toBeTruthy();
    });

    it("refuses a user that does not exist before it creates anything", async () => {
        const { result, writer } = await run(accountWith("systemuser", "fullname", "Niemand", "ownerid"));
        expect(result).toMatchObject({ created: 0, failed: 1 });
        expect(writer.requests).toEqual([]);
    });
});
