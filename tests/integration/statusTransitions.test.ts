/**
 * Target statuses that Dynamics 365 only reaches through its own messages (fulfil an order, win an
 * opportunity, resolve a case, qualify a lead, …), run against the fake writer, which enforces the
 * same rules as Dataverse (see the write contract).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import { addNode, emptyScenario, setStatus, validateScenario } from "../../src/core/plan";
import { executeRun } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["salesorder", "quote", "opportunity", "incident", "lead"]) tables[table] = await loadTableDetail(client, table);
});

/** Runs one record of the table with the target status; returns what happened after the create and the record's end state. */
async function runWithStatus(table: string, state: number, reason: number) {
    const result = setStatus(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, "n1", { state, reason }, tables[table]?.columns ?? []);
    if (!result.ok) throw new Error(result.error);
    const writer = createFakeDataverseWriter();
    const run = await executeRun(result.scenario, tables, writer, { seed: 3, now: new Date("2026-12-16T09:00:00Z") });
    const [record] = [...writer.records.values()];
    const afterCreate = writer.requests.slice(1).map((r) => (r.method === "execute" ? r.name : `update ${String(r.values.statecode)}`));
    return { run, afterCreate, end: [record?.state, record?.reason], writer };
}

describe("special status transitions", () => {
    it.each([
        ["salesorder", 1, 3, ["update 1"]],
        ["salesorder", 2, 4, ["CancelSalesOrder"]],
        ["salesorder", 3, 100002, ["FulfillSalesOrder"]],
        ["salesorder", 4, 100003, ["ConvertSalesOrderToInvoice"]],
        ["quote", 1, 3, ["update 1"]],
        ["quote", 2, 4, ["update 1", "WinQuote"]],
        ["quote", 3, 5, ["update 1", "CloseQuote"]],
        ["opportunity", 1, 3, ["WinOpportunity"]],
        ["opportunity", 2, 5, ["LoseOpportunity"]],
        ["incident", 1, 1000, ["CloseIncident"]],
        ["incident", 2, 6, ["update 2"]],
        ["lead", 1, 3, ["QualifyLead"]],
        ["lead", 2, 4, ["update 2"]],
    ] as const)("%s to state %i, reason %i", async (table, state, reason, steps) => {
        const { run, afterCreate, end } = await runWithStatus(table, state, reason);
        expect(run.failed).toBe(0);
        expect(afterCreate).toEqual(steps);
        expect(end).toEqual([state, reason]);
    });

    it("names the close activity after the record, so it carries the run prefix", async () => {
        const { run, writer } = await runWithStatus("opportunity", 1, 3);
        const win = writer.requests.find((r) => r.name === "WinOpportunity");
        expect((win?.values.OpportunityClose as { subject: string }).subject).toMatch(new RegExp(`^TDG-${run.runId}-`));
    });

    it("qualifies a lead without creating an account, contact or opportunity", async () => {
        const { writer } = await runWithStatus("lead", 1, 3);
        expect(writer.requests.find((r) => r.name === "QualifyLead")?.values).toMatchObject({
            CreateAccount: false,
            CreateContact: false,
            CreateOpportunity: false,
        });
    });
});

describe("enforced status transitions", () => {
    let anfrage: TableDetail;
    beforeAll(async () => {
        anfrage = await loadTableDetail(createFakeDataverseClient(), "new_anfrage");
        tables.new_anfrage = anfrage;
    });

    it("walks through the allowed reasons to the target", async () => {
        const { run, afterCreate, end, writer } = await runWithStatus("new_anfrage", 1, 2);
        expect(run.failed).toBe(0);
        expect(afterCreate).toEqual(["update 0", "update 1"]);
        expect(writer.requests.slice(1).map((r) => r.values.statuscode)).toEqual([100000000, 2]);
        expect(end).toEqual([1, 2]);
    });

    it("takes a direct transition in one update", async () => {
        const { afterCreate, end } = await runWithStatus("new_anfrage", 1, 100000001);
        expect(afterCreate).toEqual(["update 1"]);
        expect(end).toEqual([1, 100000001]);
    });

    it("reports a target status the allowed transitions cannot reach", () => {
        const options = (anfrage.columns.find((c) => c.type === "status") as ColumnInfo & { type: "status" }).options;
        const blocked = options.map((o) => (o.value === 100000000 ? { ...o, transitions: [100000001] } : o));
        const detail = { ...anfrage, columns: anfrage.columns.map((c) => (c.type === "status" ? { ...c, options: blocked } : c)) };
        const result = setStatus(addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario, "n1", { state: 1, reason: 2 }, detail.columns);
        if (!result.ok) throw new Error(result.error);
        expect(validateScenario(result.scenario, { new_anfrage: detail }, []).map((i) => i.code)).toContain("status-unreachable");
    });
});
