/**
 * Which lookup a card is created "for each" record of: one (the default), none, or several. With several, every
 * combination of the parents' records is created, as far as the parents agree on the ancestors they share.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { previewRun, type PreviewRecord } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    brokenPlanRule,
    connect,
    createCollection,
    disconnect,
    emptyScenario,
    markExisting,
    multipliersOf,
    parseCollection,
    pasteCards,
    copyCards,
    recordTotals,
    removeNode,
    sharedAncestors,
    MAX_RECORDS_PER_CARD,
    multiplierOptions,
    planStructure,
    validateScenario,
    serializeCollection,
    setCount,
    setMultipliers,
    totalRecords,
    type Scenario,
} from "../../src/core/plan";
import { executeRun, type RunEvent } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage", "pricelevel", "quote", "salesorder"]) tables[table] = await loadTableDetail(client, table);
});

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

const link = (s: Scenario, from: string, column: string, to: string) =>
    ok(connect(s, { from, column, to }, tables[s.nodes.find((n) => n.id === from)?.table ?? ""]?.lookups ?? []));

const add = (s: Scenario, table: string, count: number) => {
    const { scenario, node } = addNode(s, table, { x: 0, y: 0 });
    return setCount(scenario, node.id, count);
};

/**
 * n1 accounts, n2 and n3 contacts of an account each (n2 the customers, n3 the contact persons), n4 requests that point to a
 * customer (Kunde) and to a contact person (Ansprechpartner). The first lookup of n4 is its "for each" lookup.
 */
function accountsWithTwoKindsOfContacts(accounts = 2, requestsPerCombination = 1): Scenario {
    let s = add(emptyScenario(), "account", accounts);
    s = add(s, "contact", 2);
    s = add(s, "contact", 3);
    s = add(s, "new_anfrage", requestsPerCombination);
    s = link(s, "n2", "parentcustomerid", "n1");
    s = link(s, "n3", "parentcustomerid", "n1");
    s = link(s, "n4", "new_kundeid", "n2");
    return link(s, "n4", "new_ansprechpartnerid", "n3");
}

const rows = (s: Scenario, node: string): PreviewRecord[] => previewRun(s, tables, { seed: 3, now }).records.filter((r) => r.nodeId === node);
const accountOf = (s: Scenario, contactNode: string, number: number) => rows(s, contactNode).find((r) => r.number === number)?.links.parentcustomerid?.number;

describe("the lookup a card is created for each record of", () => {
    it("is the first bound lookup unless the user chooses otherwise, and the others spread their parents", () => {
        const s = accountsWithTwoKindsOfContacts(2, 2);
        expect(multipliersOf(s, "n4").map((e) => e.column)).toEqual(["new_kundeid"]);
        expect(recordTotals(s).get("n4")).toBe(2 * 2 * 2);
        const requests = rows(s, "n4");
        // Two requests per customer; the contact persons (6 of them) are handed out in turn.
        expect(requests.map((r) => r.links.new_kundeid?.number)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
        expect(requests.map((r) => r.links.new_ansprechpartnerid?.number)).toEqual([1, 2, 3, 4, 5, 6, 1, 2]);
    });

    it("can be another lookup, or none: then the count is a plain total", () => {
        const s = accountsWithTwoKindsOfContacts(2, 2);
        const byContactPerson = ok(setMultipliers(s, "n4", ["new_ansprechpartnerid"]));
        expect(recordTotals(byContactPerson).get("n4")).toBe(2 * 6);
        expect(rows(byContactPerson, "n4").map((r) => r.links.new_ansprechpartnerid?.number)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);

        const none = ok(setMultipliers(s, "n4", []));
        expect(recordTotals(none).get("n4")).toBe(2);
        expect(multipliersOf(none, "n4")).toEqual([]);
        expect(rows(none, "n4").map((r) => [r.links.new_kundeid?.number, r.links.new_ansprechpartnerid?.number])).toEqual([
            [1, 1],
            [2, 2],
        ]);
    });

    it("refuses a lookup that is not bound, and a card for an existing record", () => {
        const s = accountsWithTwoKindsOfContacts();
        expect(setMultipliers(s, "n4", ["new_vermittlerid"])).toEqual({ ok: false, error: "not-bound" });
        expect(setMultipliers(s, "n9", [])).toEqual({ ok: false, error: "unknown-node" });
        let q = ok(markExisting(addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario, "n1", true));
        q = link(add(q, "quote", 2), "n2", "pricelevelid", "n1");
        expect(setMultipliers(q, "n2", ["pricelevelid"])).toEqual({ ok: false, error: "existing-record" });
        // A lookup to an existing record is never a multiplier, and the quotes stay a plain count.
        expect(q.edges.map((e) => e.mode)).toEqual(["assign"]);
        expect(totalRecords(q)).toBe(2);
    });
});

describe("a card created for each of several parents", () => {
    it("creates every combination when the parents share nothing, the first parent changing slowest", () => {
        let s = add(add(add(emptyScenario(), "contact", 2), "contact", 3), "new_anfrage", 1);
        s = link(link(s, "n3", "new_kundeid", "n1"), "n3", "new_vermittlerid", "n2");
        s = ok(setMultipliers(s, "n3", ["new_kundeid", "new_vermittlerid"]));
        expect(recordTotals(s).get("n3")).toBe(6);
        expect(rows(s, "n3").map((r) => [r.links.new_kundeid?.number, r.links.new_vermittlerid?.number])).toEqual([
            [1, 1],
            [1, 2],
            [1, 3],
            [2, 1],
            [2, 2],
            [2, 3],
        ]);
    });

    it("repeats each combination `count` times", () => {
        let s = add(add(add(emptyScenario(), "contact", 2), "contact", 2), "new_anfrage", 3);
        s = ok(setMultipliers(link(link(s, "n3", "new_kundeid", "n1"), "n3", "new_vermittlerid", "n2"), "n3", ["new_kundeid", "new_vermittlerid"]));
        expect(recordTotals(s).get("n3")).toBe(12);
        expect(rows(s, "n3").map((r) => [r.links.new_kundeid?.number, r.links.new_vermittlerid?.number].join(","))).toEqual([
            ...["1,1", "1,1", "1,1", "1,2", "1,2", "1,2", "2,1", "2,1", "2,1", "2,2", "2,2", "2,2"],
        ]);
    });

    it("creates only the combinations whose parents belong to the same ancestor record", () => {
        const s = ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        // Two accounts, each with 2 customers and 3 contact persons: 2 * (2 * 3) = 12 combinations, not 4 * 6 = 24.
        expect(recordTotals(s).get("n4")).toBe(12);
        const requests = rows(s, "n4");
        expect(requests).toHaveLength(12);
        for (const r of requests) {
            expect(accountOf(s, "n2", r.links.new_kundeid?.number ?? 0)).toBe(accountOf(s, "n3", r.links.new_ansprechpartnerid?.number ?? 0));
        }
        expect(new Set(requests.map((r) => `${r.links.new_kundeid?.number},${r.links.new_ansprechpartnerid?.number}`)).size).toBe(12);
        expect(totalRecords(s)).toBe(2 + 4 + 6 + 12);
    });

    it("counts the sum over the consistent combinations, which is neither the product nor a multiple of the account count", () => {
        // 3 accounts. The 4 customers and the 2 contact persons are not created per account but handed the accounts in turn:
        // customers sit at accounts 1, 2, 3, 1 and contact persons at accounts 1, 2.
        let s = add(add(add(add(emptyScenario(), "account", 3), "contact", 4), "contact", 2), "new_anfrage", 1);
        s = link(link(s, "n2", "parentcustomerid", "n1"), "n3", "parentcustomerid", "n1");
        s = ok(setMultipliers(ok(setMultipliers(s, "n2", [])), "n3", []));
        s = ok(setMultipliers(link(link(s, "n4", "new_kundeid", "n2"), "n4", "new_ansprechpartnerid", "n3"), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        // Account 1: customers 1 and 4 with contact person 1; account 2: customer 2 with contact person 2; account 3 has no contact person.
        expect(recordTotals(s).get("n4")).toBe(3);
        expect(rows(s, "n4").map((r) => [r.links.new_kundeid?.number, r.links.new_ansprechpartnerid?.number])).toEqual([
            [1, 1],
            [2, 2],
            [4, 1],
        ]);
    });

    it("equals the card's records when two lookups multiply by the same parent card: only the diagonal agrees", () => {
        let s = add(add(emptyScenario(), "contact", 3), "new_anfrage", 1);
        s = link(link(s, "n2", "new_kundeid", "n1"), "n2", "new_vermittlerid", "n1");
        s = ok(setMultipliers(s, "n2", ["new_kundeid", "new_vermittlerid"]));
        expect(recordTotals(s).get("n2")).toBe(3);
        expect(rows(s, "n2").map((r) => [r.links.new_kundeid?.number, r.links.new_vermittlerid?.number])).toEqual([
            [1, 1],
            [2, 2],
            [3, 3],
        ]);
    });

    it("lets the children of such a card point to the records that exist", () => {
        const s = ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        const withChild = link(add(s, "salesorder", 1), "n5", "new_anfrageid", "n4");
        const quotes = rows(withChild, "n5");
        expect(quotes).toHaveLength(12);
        expect(quotes.map((r) => r.links.new_anfrageid?.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    });
});

describe("how the combinations are limited", () => {
    it("names the cards the parents share, so the user can be told where combinations have to agree", () => {
        const s = ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        expect(sharedAncestors(s, "n4")).toEqual(["n1"]);
        expect(sharedAncestors(accountsWithTwoKindsOfContacts(), "n4")).toEqual([]);
        let free = add(add(add(emptyScenario(), "contact", 2), "contact", 3), "new_anfrage", 1);
        free = ok(setMultipliers(link(link(free, "n3", "new_kundeid", "n1"), "n3", "new_vermittlerid", "n2"), "n3", ["new_kundeid", "new_vermittlerid"]));
        expect(sharedAncestors(free, "n3")).toEqual([]);
    });

    it("stop counting a card whose parents share an ancestor once it is over the limit per card, and say so", () => {
        // 2 accounts with 1000 + 1000 contacts each would match 2,000,000 times; the card is blocked from 10,001 records on anyway.
        let s = add(emptyScenario(), "account", 2);
        s = add(add(add(s, "contact", 1000), "contact", 1000), "new_anfrage", 1);
        s = link(link(s, "n2", "parentcustomerid", "n1"), "n3", "parentcustomerid", "n1");
        s = ok(setMultipliers(link(link(s, "n4", "new_kundeid", "n2"), "n4", "new_ansprechpartnerid", "n3"), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        expect(recordTotals(s).get("n4")).toBe(MAX_RECORDS_PER_CARD + 1);
        expect([...planStructure(s).truncated]).toEqual(["n4"]);
        expect(validateScenario(s, tables, []).filter((i) => i.code === "too-many-records")).toEqual([
            { nodeId: "n4", code: "too-many-records", column: null },
        ]);
        // The preview and the run read the same cut list.
        expect(rows(s, "n4")).toHaveLength(MAX_RECORDS_PER_CARD + 1);
    });

    it("keep the exact number of a card that fits, and count in steps of its count when it does not", () => {
        const fits = ok(setMultipliers(accountsWithTwoKindsOfContacts(2, 3), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        expect(recordTotals(fits).get("n4")).toBe(12 * 3);
        expect(planStructure(fits).truncated.size).toBe(0);
        let s = add(emptyScenario(), "account", 2);
        s = add(add(add(s, "contact", 1000), "contact", 1000), "new_anfrage", 7);
        s = link(link(s, "n2", "parentcustomerid", "n1"), "n3", "parentcustomerid", "n1");
        s = ok(setMultipliers(link(link(s, "n4", "new_kundeid", "n2"), "n4", "new_ansprechpartnerid", "n3"), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        // 1,429 combinations of 7 records are the fewest over 10,000.
        expect(recordTotals(s).get("n4")).toBe(1429 * 7);
    });

    it("stay fast on plans with very many combinations, also for the options the inspector shows", () => {
        // The cap means the work does not grow with the number of combinations; the bound is generous, it only has to tell seconds from milliseconds.
        const heavy = (accounts: number, perAccount: number) => {
            let s = add(emptyScenario(), "account", accounts);
            s = add(add(add(s, "contact", perAccount), "contact", perAccount), "new_anfrage", 1);
            s = link(link(s, "n2", "parentcustomerid", "n1"), "n3", "parentcustomerid", "n1");
            return ok(
                setMultipliers(link(link(s, "n4", "new_kundeid", "n2"), "n4", "new_ansprechpartnerid", "n3"), "n4", ["new_kundeid", "new_ansprechpartnerid"]),
            );
        };
        for (const [accounts, perAccount] of [
            [1000, 1000],
            [100, 100],
        ] as const) {
            const s = heavy(accounts, perAccount);
            const started = performance.now();
            const options = multiplierOptions(s, "n4");
            expect(options.map((o) => o.checked)).toEqual([true, true]);
            expect(recordTotals(s).get("n4")).toBeGreaterThan(MAX_RECORDS_PER_CARD);
            expect(performance.now() - started).toBeLessThan(2500);
        }
    });

    it("tell what the card would create if each option were switched, truncated or not", () => {
        const s = accountsWithTwoKindsOfContacts(2, 2);
        expect(multiplierOptions(s, "n4").map((o) => [o.edge.column, o.checked, o.total, o.truncated])).toEqual([
            // Unticking the only multiplier leaves the plain count; ticking the second one adds the matching combinations (2 × 6) times 2.
            ["new_kundeid", true, 2, false],
            ["new_ansprechpartnerid", false, 12 * 2, false],
        ]);
    });

    it("does not enumerate parents that share nothing, however large the product", () => {
        let s = add(add(add(emptyScenario(), "contact", 1000), "contact", 1000), "new_anfrage", 1000);
        s = ok(setMultipliers(link(link(s, "n3", "new_kundeid", "n1"), "n3", "new_vermittlerid", "n2"), "n3", ["new_kundeid", "new_vermittlerid"]));
        expect(recordTotals(s).get("n3")).toBe(1_000_000_000);
    });
});

describe("a run with several multipliers", () => {
    it("creates exactly the combinations of the preview and binds each lookup to the records of that combination", async () => {
        const s = ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        const events: RunEvent[] = [];
        const writer = createFakeDataverseWriter();
        const result = await executeRun(s, tables, writer, { seed: 3, now, onEvent: (e) => events.push(e) });
        expect(result).toMatchObject({ created: 2 + 4 + 6 + 12, failed: 0, skipped: 0 });
        const ids = new Map(events.flatMap((e) => (e.outcome === "created" ? [[`${e.nodeId}#${String(e.number)}`, e.id] as const] : [])));
        const { records } = previewRun(s, tables, { seed: 3, now });
        for (const record of records.filter((r) => r.nodeId === "n4")) {
            const stored = writer.records.get(ids.get(`n4#${String(record.number)}`) ?? "");
            for (const [column, target] of Object.entries(record.links)) {
                const nav = tables.new_anfrage?.lookups.find((l) => l.column === column)?.targets[0]?.navigationProperty ?? "";
                expect(stored?.values[`${nav}@odata.bind`]).toBe(`/contacts(${ids.get(`${target.nodeId}#${String(target.number)}`) ?? ""})`);
            }
        }
    });
});

describe("editing a card with several multipliers", () => {
    const both = () => ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
    const modes = (s: Scenario) => s.edges.filter((e) => e.from === "n4").map((e) => [e.column, e.mode]);

    it("keeps the other multiplier when one goes, and lets the next lookup take over only when the last one goes", () => {
        expect(modes(disconnect(both(), "n4", "new_kundeid"))).toEqual([["new_ansprechpartnerid", "perParent"]]);
        const one = ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_ansprechpartnerid"]));
        expect(modes(disconnect(one, "n4", "new_kundeid"))).toEqual([["new_ansprechpartnerid", "perParent"]]);
        expect(modes(disconnect(one, "n4", "new_ansprechpartnerid"))).toEqual([["new_kundeid", "perParent"]]);
        expect(modes(removeNode(both(), "n3"))).toEqual([["new_kundeid", "perParent"]]);
    });

    it("keeps a choice of none when another lookup goes", () => {
        let s = link(accountsWithTwoKindsOfContacts(), "n4", "new_vermittlerid", "n3");
        s = ok(setMultipliers(s, "n4", []));
        expect(modes(disconnect(s, "n4", "new_vermittlerid"))).toEqual([
            ["new_kundeid", "assign"],
            ["new_ansprechpartnerid", "assign"],
        ]);
    });

    it("keeps the mode of a lookup that is bound to another card, and spreads a new lookup on a card that has one", () => {
        const s = link(both(), "n4", "new_kundeid", "n3");
        expect(modes(s)).toEqual([
            ["new_kundeid", "perParent"],
            ["new_ansprechpartnerid", "perParent"],
        ]);
        const third = link(both(), "n4", "new_vermittlerid", "n2");
        expect(modes(third).at(-1)).toEqual(["new_vermittlerid", "assign"]);
    });

    it("keeps a choice of none, and the count, when another lookup is bound", () => {
        // A fixed count of 2 stays 2 when a second lookup is bound; it spreads the contact persons' records instead.
        let s = add(add(emptyScenario(), "contact", 3), "new_anfrage", 2);
        s = ok(setMultipliers(link(s, "n2", "new_kundeid", "n1"), "n2", []));
        expect(recordTotals(s).get("n2")).toBe(2);
        s = link(add(s, "contact", 4), "n2", "new_ansprechpartnerid", "n3");
        expect(s.edges.filter((e) => e.from === "n2").map((e) => [e.column, e.mode])).toEqual([
            ["new_kundeid", "assign"],
            ["new_ansprechpartnerid", "assign"],
        ]);
        expect(recordTotals(s).get("n2")).toBe(2);
    });

    it("lets the first lookup to a card that creates records multiply, also after lookups to existing records", () => {
        let s = ok(markExisting(addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario, "n1", true));
        s = add(add(s, "quote", 2), "account", 3);
        s = link(s, "n2", "pricelevelid", "n1");
        s = link(s, "n2", "customerid", "n3");
        expect(s.edges.filter((e) => e.from === "n2").map((e) => [e.column, e.mode])).toEqual([
            ["pricelevelid", "assign"],
            ["customerid", "perParent"],
        ]);
        expect(recordTotals(s).get("n2")).toBe(6);
    });

    it("pastes a copy with the same multipliers, and a copy keeps none", () => {
        const s = both();
        const copied = pasteCards(s, copyCards(s, ["n2", "n3", "n4"]), { x: 10, y: 10 }).scenario;
        expect(copied.edges.filter((e) => e.from === "n7").map((e) => e.mode)).toEqual(["perParent", "perParent"]);
        const none = ok(setMultipliers(s, "n4", []));
        const copiedNone = pasteCards(none, copyCards(none, ["n4"]), { x: 10, y: 10 }).scenario;
        expect(copiedNone.edges.filter((e) => e.from === "n5").map((e) => e.mode)).toEqual(["assign", "assign"]);
    });
});

describe("collection files", () => {
    it("write several multipliers as plain edge modes and read them back", () => {
        const s = ok(setMultipliers(accountsWithTwoKindsOfContacts(), "n4", ["new_kundeid", "new_ansprechpartnerid"]));
        expect(brokenPlanRule(s)).toBeNull();
        const text = serializeCollection(createCollection("C", [s]));
        const parsed = parseCollection(text);
        expect(parsed.ok && parsed.collection.scenarios[0]).toEqual(s);
        expect(recordTotals(parsed.ok ? (parsed.collection.scenarios[0] as Scenario) : s).get("n4")).toBe(12);
    });

    it("read as before when they have at most one multiplier per card, also when none is marked", () => {
        const old = accountsWithTwoKindsOfContacts();
        const parsed = parseCollection(serializeCollection(createCollection("C", [old])));
        expect(parsed.ok && recordTotals(parsed.collection.scenarios[0] as Scenario).get("n4")).toBe(recordTotals(old).get("n4"));
        const noneMarked = { ...old, edges: old.edges.map((e) => ({ ...e, mode: "assign" as const })) };
        const again = parseCollection(serializeCollection(createCollection("C", [noneMarked])));
        expect(again.ok && recordTotals(again.collection.scenarios[0] as Scenario).get("n4")).toBe(1);
    });
});
