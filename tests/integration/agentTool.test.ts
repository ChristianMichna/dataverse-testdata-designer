/**
 * The contract of the MCP tool as an AI meets it: one input with an action, one answer with a
 * status. Runs against the demo environment; nothing here knows the host.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { runAgentTool } from "../../src/core/agent";
import type { DataverseClient } from "../../src/core/ports";

const now = new Date("2026-12-16T09:00:00Z");
const client = createFakeDataverseClient();
const run = (input: unknown, using: DataverseClient = client) => runAgentTool(input, { client: using, now: () => now, seed: () => 7 });

const plan = {
    nodes: [
        { table: "contact", count: 2 },
        { table: "new_anfrage", fields: { new_name: { pattern: "Anfrage {n}" } } },
    ],
    edges: [{ from: "n2", to: "n1", column: "new_kundeid" }],
};

describe("describe", () => {
    it("lists tables for a search and describes named tables", async () => {
        const found = await run({ action: "describe", search: "anfrage" });
        expect(found).toMatchObject({ status: "success", result: { tables: [{ name: "new_anfrage" }], truncated: false } });
        const described = await run({ action: "describe", tables: ["contact"] });
        expect(described).toMatchObject({ status: "success", result: { tables: [{ name: "contact" }], unavailable: [] } });
    });

    it("narrows the columns of described tables", async () => {
        const answer = await run({ action: "describe", tables: ["contact"], columns: "mail" });
        const contact = (answer as { result: { tables: Array<{ columns: Array<{ name: string }>; columnCount: number }> } }).result.tables[0];
        expect(contact?.columns.map((c) => c.name).sort()).toEqual(["donotemail", "emailaddress1"]);
        expect(contact?.columnCount).toBe(2);
    });
});

describe("check", () => {
    it("answers with the order, the problems and a sample preview, and says the values are a sample", async () => {
        const answer = await run({ action: "check", plan });
        expect(answer.status).toBe("success");
        if (answer.status !== "success") return;
        expect(answer.result).toMatchObject({ ok: true, totalRecords: 4, problems: [], note: expect.stringContaining("sample") as string });
    });

    it("reports a plan that does not fit the environment as a result, so the AI can fix it", async () => {
        const answer = await run({ action: "check", plan: { nodes: [{ table: "new_anfrage" }] } });
        expect(answer).toMatchObject({ status: "success", result: { ok: false, problems: [{ code: "required-lookup", column: "new_kundeid" }] } });
    });

    it("reports a plan that cannot be read as an error with the path of the problem", async () => {
        const answer = await run({ action: "check", plan: { nodes: [{ count: 2 }] } });
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("plan.nodes[0].table") as string });
    });

    it("tells the AI which card is too big, since counts multiply along lookups", async () => {
        const big = {
            nodes: [
                { table: "contact", count: 1000 },
                { table: "new_anfrage", count: 1000 },
            ],
            edges: [{ from: "n2", to: "n1", column: "new_kundeid" }],
        };
        const answer = await run({ action: "check", plan: big });
        expect(answer).toMatchObject({
            status: "success",
            result: { ok: false, problems: [{ node: "n2", code: "too-many-records", message: expect.stringContaining("10000") as string }] },
        });
    });

    it("refuses a table name that is no logical name before any request is made", async () => {
        const spy = createFakeDataverseClient();
        const answer = await run({ action: "check", plan: { nodes: [{ table: "contact')?$top=1&x='" }] } }, spy);
        expect(spy.requests).toEqual([]);
        expect(answer).toMatchObject({ status: "error", error: expect.stringContaining("logical name") as string });
    });

    it("refuses a plan with more tables than one call checks", async () => {
        const tables = Array.from({ length: 13 }, (_, i) => ({ table: `new_t${String(i)}` }));
        const answer = await run({ action: "check", plan: { nodes: tables } });
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("at most 12 tables") as string });
    });
});

describe("what the tool refuses", () => {
    it("explains that creating records needs the tool window", async () => {
        const answer = await run({ action: "run", plan });
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("windowed") as string });
    });

    it("explains that deleting records needs the tool window, and never deletes", async () => {
        const answer = await run({ action: "cleanup", plan, runId: "AB234" });
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("windowed") as string });
    });

    it.each([
        ["no input", undefined, "action"],
        ["an unknown action", { action: "delete" }, "describe, check, run, cleanup"],
        ["a check without a plan", { action: "check" }, "plan"],
        ["tables that are not a list of names", { action: "describe", tables: "contact" }, "tables"],
        ["a column filter that is not a text", { action: "describe", tables: ["contact"], columns: ["mail"] }, "columns"],
    ])("names what is wrong for %s", async (_what, input, expected) => {
        const answer = await run(input);
        expect(answer.status).toBe("error");
        expect(answer.status === "error" && answer.error).toContain(expected);
    });

    it("says so when the host has no connection", async () => {
        const answer = await run({ action: "describe" }, { ...client, getEnvironment: () => Promise.resolve(null) });
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("connection") as string });
    });

    it("turns a failing environment into an error instead of throwing", async () => {
        const answer = await run(
            { action: "describe" },
            { getEnvironment: () => client.getEnvironment(), getJson: () => Promise.reject(new Error("429 Too Many Requests")) },
        );
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("429") as string });
    });
});
