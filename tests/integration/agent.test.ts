/**
 * What an AI gets through the MCP tool: finding and describing tables, handing in a plan in a
 * short form, and checking it before anything is created. All of it runs against the demo
 * environment through the same ports as the designer.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { checkPlan, describeTables, findTables, readAgentPlan } from "../../src/core/agent";
import { createCollection, serializeCollection, type Scenario } from "../../src/core/plan";

const client = createFakeDataverseClient();
const containing = (text: string): string => expect.stringContaining(text) as string;
const now = new Date("2026-12-16T09:00:00Z");

function planOf(input: unknown): Scenario {
    const result = readAgentPlan(input);
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** Two customers with two requests each, a broker assigned: the example of the product. */
const requestPlan = {
    name: "Anfragen",
    nodes: [
        { table: "contact", count: 2, alias: "Kunde" },
        { table: "contact", count: 1, alias: "Vermittler" },
        { table: "new_anfrage", count: 2, fields: { new_name: { pattern: "Anfrage {n}" }, new_kanal: 100000003 } },
    ],
    edges: [
        { from: "n3", column: "new_kundeid", to: "n1" },
        { from: "n3", column: "new_vermittlerid", to: "n2" },
    ],
};

describe("reading a plan from an AI", () => {
    it("completes ids, edge details, field values and the layout, so the plan equals one built on the canvas", () => {
        const scenario = planOf(requestPlan);
        expect(scenario.nodes.map((n) => [n.id, n.table, n.alias, n.count])).toEqual([
            ["n1", "contact", "Kunde", 2],
            ["n2", "contact", "Vermittler", 1],
            ["n3", "new_anfrage", null, 2],
        ]);
        // The first lookup of a card says how many records per parent, later ones hand records out.
        expect(scenario.edges).toEqual([
            { id: "e1", from: "n3", to: "n1", column: "new_kundeid", targetTable: "contact", mode: "perParent" },
            { id: "e2", from: "n3", to: "n2", column: "new_vermittlerid", targetTable: "contact", mode: "assign" },
        ]);
        expect(scenario.nodes[2]?.fields).toEqual({
            new_name: { kind: "pattern", pattern: "Anfrage {n}" },
            new_kanal: { kind: "fixed", value: 100000003 },
        });
        const [kunde, vermittler, anfrage] = scenario.nodes.map((n) => n.position);
        expect(anfrage?.x).toBeGreaterThan(kunde?.x ?? Infinity);
        expect(vermittler).not.toEqual(kunde);
    });

    it("keeps what the AI chose: ids, positions, modes and a target status", () => {
        const scenario = planOf({
            nodes: [
                { id: "kunde", table: "contact", position: { x: 5, y: 6 } },
                { id: "auftrag", table: "salesorder", status: { state: 3, reason: 4 } },
            ],
            edges: [{ id: "kante", from: "auftrag", to: "kunde", column: "customerid", mode: "assign" }],
        });
        expect(scenario.nodes[0]).toMatchObject({ id: "kunde", position: { x: 5, y: 6 } });
        expect(scenario.nodes[1]?.status).toEqual({ state: 3, reason: 4 });
        expect(scenario.edges[0]).toMatchObject({ id: "kante", mode: "assign", targetTable: "contact" });
    });

    it("lays out a card whose position is null like one without a position", () => {
        const scenario = planOf({ nodes: [{ table: "contact", position: null }, { table: "account" }] });
        expect(scenario.nodes[0]?.position).not.toEqual(scenario.nodes[1]?.position);
    });

    it("accepts a whole collection file as well and uses its first scenario", () => {
        const scenario = planOf(requestPlan);
        const file: unknown = JSON.parse(serializeCollection(createCollection("Datei", [scenario])));
        expect(planOf(file)).toEqual(scenario);
    });

    it.each([
        ["a plan that is not an object", "contact", "plan must be an object"],
        ["a card without a table", { nodes: [{ count: 2 }] }, "plan.nodes[0].table"],
        ["an unknown card in an edge", { nodes: [{ table: "contact" }], edges: [{ from: "n1", to: "n9", column: "x" }] }, 'unknown node "n9"'],
        ["a plan without cards", { nodes: [] }, "at least one card"],
        ["a count out of range", { nodes: [{ table: "contact", count: 5000 }] }, "plan.nodes[0].count"],
        [
            "a cycle",
            {
                nodes: [{ table: "contact" }, { table: "contact" }],
                edges: [
                    { from: "n1", to: "n2", column: "a" },
                    { from: "n2", to: "n1", column: "b" },
                ],
            },
            "cycle",
        ],
    ])("names the problem for %s", (_what, input, expected) => {
        const result = readAgentPlan(input);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error).toContain(expected);
    });
});

describe("finding and describing tables", () => {
    it("finds tables by display or logical name, best match first", async () => {
        const result = await findTables(client, { search: "kontakt" });
        expect(result.tables[0]).toMatchObject({ name: "contact", displayName: "Kontakt" });
        expect(result.tables.map((t) => t.name)).not.toContain("account");
    });

    it("lists a limited number of tables without a search and says when it cut the list", async () => {
        const result = await findTables(client, { limit: 3 });
        expect(result.tables).toHaveLength(3);
        expect(result.truncated).toBe(true);
    });

    it("describes what an AI needs to fill a card: settable columns, lookups with their targets, statuses", async () => {
        const { tables, unavailable } = await describeTables(client, ["new_anfrage", "salesorder"]);
        expect(unavailable).toEqual([]);
        const anfrage = tables.find((t) => t.name === "new_anfrage");
        expect(anfrage).toMatchObject({ displayName: "Anfrage", primaryNameColumn: "new_name" });
        const columns = anfrage?.columns ?? [];
        expect(columns.find((c) => c.name === "new_kanal")).toMatchObject({
            type: "choice",
            required: true,
            options: [
                { value: 100000000, label: "Webformular" },
                { value: 100000001, label: "Telefon" },
                { value: 100000002, label: "E-Mail" },
                { value: 100000003, label: "Messe" },
            ],
        });
        expect(columns.find((c) => c.name === "new_name")).toMatchObject({ type: "text", maxLength: 200 });
        // Not settable by a user: the id, helper columns of lookups, lookups themselves (they come from edges), status.
        const names = columns.map((c) => c.name);
        expect(names).not.toContain("new_anfrageid");
        expect(names).not.toContain("new_kundeidname");
        expect(names).not.toContain("new_kundeid");
        expect(anfrage?.lookups).toContainEqual({ column: "new_kundeid", displayName: "Kunde", required: true, targets: ["contact"] });
        expect(anfrage?.lookups.map((l) => l.column)).toEqual(expect.arrayContaining(["new_ansprechpartnerid", "new_vermittlerid"]));
        expect(anfrage?.statuses).toContainEqual({ state: 1, stateLabel: "Inaktiv", reason: 2, reasonLabel: "Abgeschlossen" });
        expect(tables.find((t) => t.name === "salesorder")?.lookups.find((l) => l.column === "customerid")?.targets).toEqual(["account", "contact"]);
    });

    it("describes a table once, in the order asked, and refuses to describe more than a handful per call", async () => {
        const asked = ["contact", "account", "contact", "task", "new_anfrage", "salesorder", "systemuser", "product", "pricelevel", "quote", "lead"];
        const { tables, unavailable } = await describeTables(client, asked);
        expect(tables.map((t) => t.name)).toEqual(["contact", "account", "task", "new_anfrage", "salesorder", "systemuser", "product", "pricelevel"]);
        expect(unavailable.map((u) => u.table)).toEqual(["quote", "lead"]);
    });

    it("lists tables that could not be described in the order asked", async () => {
        const { unavailable } = await describeTables(client, ["new_b", "contact", "new_a"]);
        expect(unavailable.map((u) => u.table)).toEqual(["new_b", "new_a"]);
    });

    it("reports a table the environment does not have and still describes the others", async () => {
        const { tables, unavailable } = await describeTables(client, ["contact", "new_gibtesnicht"]);
        expect(tables.map((t) => t.name)).toEqual(["contact"]);
        expect(unavailable).toEqual([{ table: "new_gibtesnicht", message: containing("new_gibtesnicht") }]);
    });
});

describe("checking a plan", () => {
    it("shows the order, the number of records and the first records with the run prefix", async () => {
        const check = await checkPlan(client, planOf(requestPlan), { seed: 7, now });
        expect(check.ok).toBe(true);
        expect(check.problems).toEqual([]);
        expect(check.totalRecords).toBe(2 + 1 + 4);
        expect(check.levels).toEqual([
            [
                { node: "n1", table: "contact", alias: "Kunde", records: 2 },
                { node: "n2", table: "contact", alias: "Vermittler", records: 1 },
            ],
            [{ node: "n3", table: "new_anfrage", alias: null, records: 4 }],
        ]);
        expect(check.runId).toMatch(/^[0-9A-Z]{5}$/);
        const first = check.preview.find((r) => r.node === "n3" && r.number === 1);
        expect(first?.values.new_name).toBe(`TDG-${check.runId}-Anfrage 1`);
        expect(first?.links).toEqual({ new_kundeid: "n1#1", new_vermittlerid: "n2#1" });
    });

    it("cuts the preview to a few records per card, so a large plan stays readable", async () => {
        const check = await checkPlan(client, planOf({ nodes: [{ table: "account", count: 500 }] }), { seed: 7, now, previewPerCard: 2 });
        expect(check.totalRecords).toBe(500);
        expect(check.preview).toHaveLength(2);
    });

    it("explains every problem in words an AI can act on", async () => {
        const plan = planOf({
            nodes: [{ table: "new_anfrage", fields: { new_spitzname: "x", new_kanal: 7 } }, { table: "new_gibtesnicht" }],
        });
        const check = await checkPlan(client, plan, { seed: 7, now });
        expect(check.ok).toBe(false);
        expect(check.problems).toEqual([
            { node: "n1", table: "new_anfrage", column: "new_spitzname", code: "unknown-column", message: containing('"new_spitzname"') },
            { node: "n1", table: "new_anfrage", column: "new_kanal", code: "invalid-value", message: containing('"new_kanal"') },
            { node: "n1", table: "new_anfrage", column: "new_kundeid", code: "required-lookup", message: containing("new_kundeid") },
            { node: "n2", table: "new_gibtesnicht", column: null, code: "metadata-failed", message: containing("new_gibtesnicht") },
        ]);
        // Nothing is previewed for a plan that cannot run.
        expect(check.preview).toEqual([]);
    });
});
