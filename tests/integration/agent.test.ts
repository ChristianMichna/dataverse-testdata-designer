/**
 * What an AI gets through the MCP tool: finding and describing tables, handing in a plan in a
 * short form, and checking it before anything is created. All of it runs against the demo
 * environment through the same ports as the designer.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { A } from "../../src/adapters/fake/fixtures/rawBuilders";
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

describe("multi-select, owner and currency in a plan from an AI", () => {
    it("lists the options of a multi-select column and takes several of them as one text", async () => {
        const described = await describeTables(client, ["new_anfrage"]);
        const column = described.tables[0]?.columns.find((c) => c.name === "new_interessen");
        expect(column?.options?.map((o) => o.value)).toEqual([100000000, 100000001, 100000002]);
        const plan = planOf({
            nodes: [
                { table: "contact", count: 1 },
                { table: "new_anfrage", fields: { new_interessen: "100000000,100000002" } },
            ],
            edges: [{ from: "n2", column: "new_kundeid", to: "n1" }],
        });
        expect((await checkPlan(client, plan, { seed: 1, now })).problems).toEqual([]);
    });

    it("binds the owner and the currency to existing records", async () => {
        const plan = planOf({
            nodes: [
                { table: "systemuser", existing: { column: "fullname", value: "Anna Admin" } },
                { table: "transactioncurrency", existing: { column: "isocurrencycode", value: "EUR" } },
                { table: "account", count: 2 },
            ],
            edges: [
                { from: "n3", column: "ownerid", to: "n1" },
                { from: "n3", column: "transactioncurrencyid", to: "n2" },
            ],
        });
        const check = await checkPlan(client, plan, { seed: 1, now });
        expect(check).toMatchObject({ ok: true, totalRecords: 2, problems: [] });
        expect(check.preview.map((p) => p.links)).toEqual(Array(2).fill({ ownerid: "n1#1", transactioncurrencyid: "n2#1" }));
    });
});

describe("other ways to fill a column in a plan from an AI", () => {
    const inquiries = (fields: unknown) => ({
        nodes: [
            { table: "contact", count: 2, fields: { lastname: "Meier" } },
            { table: "new_anfrage", count: 4, fields },
        ],
        edges: [{ from: "n2", column: "new_kundeid", to: "n1", mode: "assign" }],
    });

    it("reads a list of values as a pick by chance, and previews values from the list", async () => {
        const plan = planOf(inquiries({ new_kanal: [{ value: 100000001, weight: 3 }, 100000003] }));
        expect(plan.nodes[1]?.fields.new_kanal).toEqual({
            kind: "list",
            items: [
                { value: 100000001, weight: 3 },
                { value: 100000003, weight: 1 },
            ],
        });
        const check = await checkPlan(client, plan, { seed: 1, now });
        expect(check.problems).toEqual([]);
        expect(check.preview.filter((p) => p.node === "n2").every((p) => [100000001, 100000003].includes(p.values.new_kanal as number))).toBe(true);
    });

    it("reads the full form of a sequence, a range and fake data, and a value of the parent in a pattern", async () => {
        const plan = planOf(
            inquiries({
                new_name: { pattern: "{new_kundeid.lastname}-{n}" },
                new_volumen: { kind: "sequence", start: 1000, step: 500 },
                new_wahrscheinlichkeit: { kind: "range", min: 10, max: 20 },
                new_eingang: { kind: "range", min: "today-7d", max: "today" },
            }),
        );
        const check = await checkPlan(client, plan, { seed: 1, now, previewPerCard: 4 });
        expect(check.problems).toEqual([]);
        const inquiryRows = check.preview.filter((p) => p.node === "n2");
        expect(inquiryRows.map((p) => p.values.new_volumen)).toEqual([1000, 1500, 2000, 2500]);
        expect(inquiryRows.map((p) => String(p.values.new_name).replace(/^TDG-[A-Z0-9]+-/, ""))).toEqual(["Meier-1", "Meier-2", "Meier-3", "Meier-4"]);
    });

    it("says which setting is wrong in words an AI can act on", async () => {
        const check = await checkPlan(client, planOf(inquiries({ new_name: { pattern: "{new_vermittlerid.lastname}" } })), { seed: 1, now });
        expect(check.problems.map((p) => p.message)).toEqual([containing("not bound on this card")]);
    });
});

describe("existing records in a plan from an AI", () => {
    const quotes = (name: string) => ({
        nodes: [
            { table: "pricelevel", existing: { column: "name", value: name } },
            { table: "quote", count: 2 },
        ],
        edges: [{ from: "n2", column: "pricelevelid", to: "n1" }],
    });

    it("reads the short form, checks that the record exists and previews only the cards that create records", async () => {
        const check = await checkPlan(client, planOf(quotes("Standardpreisliste")), { seed: 1, now });
        expect(check).toMatchObject({ ok: true, totalRecords: 2, problems: [] });
        expect(check.levels.flat().map((s) => s.node)).toEqual(["n2"]);
        expect(check.preview.map((p) => p.links.pricelevelid)).toEqual(["n1#1", "n1#1"]);
    });

    it("lays an existing card out in a column of its own, left of the cards that point to it", () => {
        const [existing, created] = planOf(quotes("Standardpreisliste")).nodes;
        expect(existing?.position.x).toBeLessThan(created?.position.x ?? 0);
        const rect = (n: typeof existing) => ({ left: n?.position.x ?? 0, top: n?.position.y ?? 0 });
        expect(rect(existing)).not.toEqual(rect(created));
    });

    it("reports a record that does not exist, and an incomplete card, as problems", async () => {
        const missing = await checkPlan(client, planOf(quotes("Gibt es nicht")), { seed: 1, now });
        expect(missing.ok).toBe(false);
        expect(missing.problems).toEqual([expect.objectContaining({ node: "n1", code: "existing-not-found", message: containing("Gibt es nicht") })]);
        const incomplete = await checkPlan(client, planOf({ ...quotes("x"), nodes: [{ table: "pricelevel", existing: {} }, { table: "quote" }] }), {
            seed: 1,
            now,
        });
        expect(incomplete.problems.map((p) => p.code)).toEqual(["existing-incomplete"]);
    });
});

describe("many-to-many links in a plan from an AI", () => {
    const linked = (relationship: string, counts = [1, 1]) => ({
        nodes: [
            { table: "contact", count: 1 },
            { table: "new_anfrage", count: counts[0] },
            { table: "product", count: counts[1] },
        ],
        edges: [{ from: "n2", column: "new_kundeid", to: "n1" }],
        associations: [{ from: "n2", to: "n3", relationship }],
    });

    it("tells which relationships a table has, completes the id and the mode of a link, and checks the plan", async () => {
        const described = await describeTables(client, ["new_anfrage"]);
        expect(described.tables[0]?.manyToMany).toEqual([{ relationship: "new_anfrage_product", otherTable: "product" }]);
        const plan = planOf(linked("new_anfrage_product"));
        expect(plan.associations).toEqual([{ id: "a1", from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "all" }]);
        expect((await checkPlan(client, plan, { seed: 1, now })).problems).toEqual([]);
    });

    it("explains a relationship the table does not have, and a link that would join too many records", async () => {
        const unknown = await checkPlan(client, planOf(linked("no_such_relationship")), { seed: 1, now });
        expect(unknown.problems).toEqual([expect.objectContaining({ code: "unknown-relationship", message: containing("no_such_relationship") })]);
        const huge = await checkPlan(client, planOf(linked("new_anfrage_product", [1000, 1000])), { seed: 1, now });
        expect(huge.problems.map((p) => p.code)).toContain("too-many-associations");
    });
});

describe("reading a plan from an AI", () => {
    it("takes the language and the factor of the plan, and refuses what the tool does not know", () => {
        const scenario = planOf({ ...requestPlan, locale: "fr", scale: 5 });
        expect([scenario.locale, scenario.scale]).toEqual(["fr", 5]);
        const plain = planOf(requestPlan);
        expect(plain).not.toHaveProperty("locale");
        expect(plain).not.toHaveProperty("scale");
        for (const bad of [{ locale: "klingon" }, { scale: 0 }, { scale: "5" }]) {
            expect(readAgentPlan({ ...requestPlan, ...bad })).toMatchObject({ ok: false });
        }
    });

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

    it("stacks the cards of one level far enough apart that they do not cover each other, more so for cards that carry lookups", () => {
        const gap = (scenario: Scenario, upper: string, lower: string): number => {
            const [a, b] = [upper, lower].map((id) => scenario.nodes.find((n) => n.id === id)?.position.y ?? NaN);
            return (b ?? NaN) - (a ?? NaN);
        };
        const plain = planOf({ nodes: [{ table: "contact" }, { table: "contact" }] });
        expect(gap(plain, "n1", "n2")).toBeGreaterThanOrEqual(240);
        const linked = planOf({
            nodes: [{ table: "account" }, { table: "contact" }, { table: "contact" }],
            edges: [
                { from: "n2", to: "n1", column: "parentcustomerid" },
                { from: "n3", to: "n1", column: "parentcustomerid" },
            ],
        });
        expect(gap(linked, "n2", "n3")).toBeGreaterThan(gap(plain, "n1", "n2"));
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

describe("describing a wide table", () => {
    /** A contact with 80 more text columns and a choice with 40 options, like a long-grown real table. */
    const wide = createFakeDataverseClient({
        ...demoEnvironment,
        attributes: {
            ...demoEnvironment.attributes,
            contact: [
                ...(demoEnvironment.attributes.contact ?? []),
                A.choice(
                    "new_branche",
                    "Branche",
                    Array.from({ length: 40 }, (_, i): [number, string] => [100000000 + i, `Branche ${String(i)}`]),
                ),
                ...Array.from({ length: 80 }, (_, i) => A.text(`new_extra${String(i).padStart(2, "0")}`, `Zusatz ${String(i)}`, 50)),
            ],
        },
    });

    it("shows the required columns first and says how many columns there are when it cuts the list", async () => {
        const { tables } = await describeTables(wide, ["contact"]);
        const contact = tables[0];
        expect(contact?.columns).toHaveLength(60);
        expect(contact?.columnsTruncated).toBe(true);
        expect(contact?.columnCount).toBeGreaterThan(80);
        expect(contact?.columns[0]?.name).toBe("lastname");
    });

    it("narrows the columns by a text found in their logical or display name", async () => {
        const { tables } = await describeTables(wide, ["contact"], { columns: "zusatz 7" });
        const contact = tables[0];
        expect(contact?.columns.map((c) => c.name)).toEqual([
            "new_extra07",
            "new_extra70",
            "new_extra71",
            "new_extra72",
            "new_extra73",
            "new_extra74",
            "new_extra75",
            "new_extra76",
            "new_extra77",
            "new_extra78",
            "new_extra79",
        ]);
        expect(contact?.columnsTruncated).toBe(false);
        expect(contact?.columnCount).toBe(11);
        const byLogicalName = await describeTables(wide, ["contact"], { columns: "EMAILADDRESS" });
        expect(byLogicalName.tables[0]?.columns.map((c) => c.name)).toEqual(["emailaddress1"]);
    });

    it("lists the first options of a long choice and says how many there are", async () => {
        const { tables } = await describeTables(wide, ["contact"], { columns: "new_branche" });
        const branche = tables[0]?.columns[0];
        expect(branche?.options).toHaveLength(25);
        expect(branche?.optionCount).toBe(40);
    });

    it("leaves the short lists of the demo tables whole", async () => {
        const { tables } = await describeTables(client, ["contact"]);
        expect(tables[0]).toMatchObject({ columnsTruncated: false });
        expect(tables[0]?.columns.find((c) => c.name === "gendercode")).not.toHaveProperty("optionCount");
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

    it("estimates what the run costs, and has no estimate while the plan has problems", async () => {
        const check = await checkPlan(client, planOf(requestPlan), { seed: 7, now });
        // Two levels (contacts, then requests), one request each on a host with batches.
        expect(check.estimate).toMatchObject({ records: 7, requests: { creates: 2, total: 2 } });
        const broken = await checkPlan(client, planOf({ nodes: [{ table: "no_such_table" }] }), { seed: 7, now });
        expect(broken.estimate).toBeNull();
    });

    it("creates a request for each of two contacts when both edges say perParent, and only for the pairs of the same account", async () => {
        const plan = {
            nodes: [
                { table: "account", count: 2 },
                { table: "contact", count: 2 },
                { table: "contact", count: 3 },
                { table: "new_anfrage", count: 1 },
            ],
            edges: [
                { from: "n2", column: "parentcustomerid", to: "n1" },
                { from: "n3", column: "parentcustomerid", to: "n1" },
                { from: "n4", column: "new_kundeid", to: "n2", mode: "perParent" },
                { from: "n4", column: "new_ansprechpartnerid", to: "n3", mode: "perParent" },
            ],
        };
        const check = await checkPlan(client, planOf(plan), { seed: 7, now, previewPerCard: 100 });
        expect(check.ok).toBe(true);
        // 2 accounts, each with 2 customers and 3 contact persons: 2 * 2 * 3 pairs, not 4 * 6.
        expect(check.levels.flat().find((s) => s.node === "n4")?.records).toBe(12);
        expect(check.preview.filter((r) => r.node === "n4")).toHaveLength(12);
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
