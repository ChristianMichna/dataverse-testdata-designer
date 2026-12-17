/**
 * Designing a plan with the real lookup metadata of the demo environment.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type LookupInfo } from "../../src/core/metadata";
import {
    addNode,
    connect,
    connectFirstFree,
    disconnect,
    emptyScenario,
    lookupChoices,
    lookupRows,
    removeNode,
    clampCount,
    setCount,
    type Scenario,
} from "../../src/core/plan";

const lookups: Record<string, LookupInfo[]> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "account", "new_anfrage", "salesorder"]) lookups[table] = (await loadTableDetail(client, table)).lookups;
});

function build(...tables: string[]): Scenario {
    return tables.reduce((s, table, i) => addNode(s, table, { x: i * 300, y: 0 }).scenario, emptyScenario());
}

function must(result: ReturnType<typeof connect>): Scenario {
    if (!result.ok) throw new Error(`connect refused: ${result.error}`);
    return result.scenario;
}

describe("plan commands", () => {
    it("adds the same table as several nodes", () => {
        const s = build("contact", "contact", "new_anfrage");
        expect(s.nodes.map((n) => [n.id, n.table])).toEqual([
            ["n1", "contact"],
            ["n2", "contact"],
            ["n3", "new_anfrage"],
        ]);
    });

    it("binds several lookups of one node to different nodes of the same table", () => {
        let s = build("contact", "contact", "contact", "new_anfrage");
        s = must(connect(s, { from: "n4", column: "new_kundeid", to: "n1" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n4", column: "new_ansprechpartnerid", to: "n2" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n4", column: "new_vermittlerid", to: "n3" }, lookups.new_anfrage ?? []));
        expect(s.edges.map((e) => [e.column, e.to, e.mode])).toEqual([
            ["new_kundeid", "n1", "perParent"],
            ["new_ansprechpartnerid", "n2", "assign"],
            ["new_vermittlerid", "n3", "assign"],
        ]);
    });

    it("replaces the edge when a lookup column is bound again", () => {
        let s = build("contact", "contact", "new_anfrage");
        s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n2" }, lookups.new_anfrage ?? []));
        expect(s.edges).toHaveLength(1);
        expect(s.edges[0]).toMatchObject({ id: "e1", to: "n2", mode: "perParent" });
    });

    it("keeps the order of a card's lookups when one is bound again", () => {
        let s = build("contact", "contact", "new_anfrage");
        s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n3", column: "new_vermittlerid", to: "n2" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n2" }, lookups.new_anfrage ?? []));
        expect(s.edges.map((e) => [e.column, e.to, e.mode])).toEqual([
            ["new_kundeid", "n2", "perParent"],
            ["new_vermittlerid", "n2", "assign"],
        ]);
    });

    it("records the chosen table of a polymorphic lookup", () => {
        let s = build("account", "contact");
        s = must(connect(s, { from: "n2", column: "parentcustomerid", to: "n1" }, lookups.contact ?? []));
        expect(s.edges[0]?.targetTable).toBe("account");
    });

    it("refuses lookups to the wrong table, unknown columns, self references and cycles", () => {
        const s = build("contact", "account");
        expect(connect(s, { from: "n1", column: "parentcustomerid", to: "n1" }, lookups.contact ?? [])).toEqual({ ok: false, error: "self-reference" });
        expect(connect(s, { from: "n1", column: "lastname", to: "n2" }, lookups.contact ?? [])).toEqual({ ok: false, error: "not-a-lookup" });
        const withOrder = addNode(s, "salesorder", { x: 0, y: 0 }).scenario;
        expect(connect(withOrder, { from: "n3", column: "pricelevelid", to: "n1" }, lookups.salesorder ?? [])).toEqual({ ok: false, error: "wrong-target" });

        const linked = must(connect(s, { from: "n1", column: "parentcustomerid", to: "n2" }, lookups.contact ?? []));
        expect(connect(linked, { from: "n2", column: "primarycontactid", to: "n1" }, lookups.account ?? [])).toEqual({ ok: false, error: "cycle" });
    });

    it("removes a node together with its edges", () => {
        let s = build("account", "contact");
        s = must(connect(s, { from: "n2", column: "parentcustomerid", to: "n1" }, lookups.contact ?? []));
        s = removeNode(s, "n1");
        expect(s.nodes.map((n) => n.id)).toEqual(["n2"]);
        expect(s.edges).toEqual([]);
    });

    it("lets the next lookup count per parent when the per-parent lookup goes", () => {
        let s = build("contact", "contact", "new_anfrage");
        s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n3", column: "new_vermittlerid", to: "n2" }, lookups.new_anfrage ?? []));
        const modes = (scenario: Scenario) => scenario.edges.map((e) => [e.column, e.mode]);
        expect(modes(disconnect(s, "n3", "new_kundeid"))).toEqual([["new_vermittlerid", "perParent"]]);
        expect(modes(removeNode(s, "n1"))).toEqual([["new_vermittlerid", "perParent"]]);
    });

    it("keeps counts whole and within limits", () => {
        const s = build("contact");
        expect(setCount(s, "n1", 0).nodes[0]?.count).toBe(1);
        expect(setCount(s, "n1", 2.6).nodes[0]?.count).toBe(3);
        expect(setCount(s, "n1", 5000).nodes[0]?.count).toBe(1000);
    });

    it("clampCount says which count a typed number stands for", () => {
        expect([0, -3, 2.6, 5000, 1000, Number.NaN, Number.POSITIVE_INFINITY].map(clampCount)).toEqual([1, 1, 3, 1000, 1000, 1, 1]);
    });

    it("offers each lookup only the nodes of its target tables", () => {
        const s = build("account", "contact", "new_anfrage");
        const choices = lookupChoices(s, "n3", lookups.new_anfrage ?? []);
        const kunde = choices.find((c) => c.lookup.column === "new_kundeid");
        expect(kunde?.candidates.map((n) => n.id)).toEqual(["n2"]);
        const customer = lookupChoices(s, "n2", lookups.contact ?? []).find((c) => c.lookup.column === "parentcustomerid");
        expect(customer?.candidates.map((n) => n.id)).toEqual(["n1"]);
    });

    it("draws an edge through the first free lookup that fits", () => {
        let s = build("contact", "contact", "new_anfrage");
        s = must(connectFirstFree(s, "n3", "n1", lookups.new_anfrage ?? []));
        s = must(connectFirstFree(s, "n3", "n2", lookups.new_anfrage ?? []));
        expect(s.edges.map((e) => e.column)).toEqual(["new_ansprechpartnerid", "new_kundeid"]);
        s = must(connectFirstFree(s, "n3", "n1", lookups.new_anfrage ?? []));
        expect(connectFirstFree(s, "n3", "n2", lookups.new_anfrage ?? [])).toEqual({ ok: false, error: "no-free-lookup" });
    });

    it("lists the lookups shown on a card: the ones the user opened and the bound ones, in a stable order", () => {
        let s = build("contact", "contact", "new_anfrage");
        const rows = (shown: string[]) =>
            lookupRows(s, "n3", lookups.new_anfrage, shown).map((r) => [r.column, r.current?.to ?? null, r.candidates.map((n) => n.id)] as const);
        // Opened but not bound: an empty row that already knows which cards fit.
        expect(rows(["new_vermittlerid"])).toEqual([
            ["new_kundeid", null, ["n1", "n2"]],
            ["new_vermittlerid", null, ["n1", "n2"]],
        ]);
        // Binding keeps the row where it was; edges the user never opened (an import) follow after the opened ones.
        s = must(connect(s, { from: "n3", column: "new_vermittlerid", to: "n2" }, lookups.new_anfrage ?? []));
        s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, lookups.new_anfrage ?? []));
        expect(rows(["new_kundeid"])).toEqual([
            ["new_kundeid", "n1", ["n1", "n2"]],
            ["new_vermittlerid", "n2", ["n1", "n2"]],
        ]);
        // A required lookup always has a row, before the ones the user opened, so it cannot be forgotten.
        expect(rows([]).map((r) => r[0])).toEqual(["new_kundeid", "new_vermittlerid"]);
        expect(lookupRows(s, "n3", lookups.new_anfrage, ["new_vermittlerid"]).map((r) => r.required)).toEqual([true, false]);
        expect(rows(["new_ansprechpartnerid", "new_vermittlerid"]).map((r) => r[0])).toEqual(["new_kundeid", "new_ansprechpartnerid", "new_vermittlerid"]);
    });

    it("keeps an edge on a column the environment does not know as a row without metadata", () => {
        let s = build("contact", "new_anfrage");
        s = { ...s, edges: [{ id: "e1", from: "n2", to: "n1", column: "new_altervermittlerid", targetTable: "contact", mode: "perParent" }] };
        expect(lookupRows(s, "n2", lookups.new_anfrage, [])).toMatchObject([
            { column: "new_kundeid", lookup: { column: "new_kundeid" } },
            { column: "new_altervermittlerid", lookup: null },
        ]);
        // While the metadata is still loading, a shown column has no row yet.
        expect(lookupRows(s, "n2", undefined, ["new_kundeid"]).map((r) => r.column)).toEqual(["new_altervermittlerid"]);
    });
});
