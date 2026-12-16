/**
 * Cleanup: one FetchXML query per table that finds the run's records by their prefix, in an
 * order a bulk-delete job can follow (records that point to others first).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, cleanupQueries, connect, emptyScenario, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** Firma <- Kontakt (Kunde) <- Anfrage, plus a second contact card as broker of the request. */
function plan(): Scenario {
    let s = emptyScenario();
    for (const table of ["account", "contact", "contact", "new_anfrage"]) s = addNode(s, table, { x: 0, y: 0 }).scenario;
    s = ok(connect(s, { from: "n2", column: "parentcustomerid", to: "n1" }, tables.contact?.lookups ?? []));
    s = ok(connect(s, { from: "n4", column: "new_kundeid", to: "n2" }, tables.new_anfrage?.lookups ?? []));
    return ok(connect(s, { from: "n4", column: "new_vermittlerid", to: "n3" }, tables.new_anfrage?.lookups ?? []));
}

describe("cleanup queries", () => {
    it("lists each table once, the records that point to others first", () => {
        expect(cleanupQueries(plan(), tables, "ABCDE").map((q) => q.table)).toEqual(["new_anfrage", "contact", "account"]);
    });

    it("finds the records of one run by the prefix in each table's prefix column", () => {
        const contact = cleanupQueries(plan(), tables, "ABCDE").find((q) => q.table === "contact");
        expect(contact?.column).toBe("lastname");
        expect(contact?.fetchXml).toBe(
            '<fetch><entity name="contact"><attribute name="contactid" /><filter><condition attribute="lastname" operator="like" value="TDG-ABCDE-%" /></filter></entity></fetch>',
        );
    });

    it("finds the records of every run when no run id is given", () => {
        const account = cleanupQueries(plan(), tables, null).find((q) => q.table === "account");
        expect(account?.fetchXml).toContain('<condition attribute="name" operator="like" value="TDG-%" />');
    });

    it("leaves out tables without metadata or without a prefix column", () => {
        const s = addNode(plan(), "salesorder", { x: 0, y: 0 }).scenario;
        const account = tables.account as TableDetail;
        const withoutText = { ...tables, account: { ...account, columns: account.columns.filter((c) => c.type !== "text") } };
        expect(cleanupQueries(s, withoutText, "ABCDE").map((q) => q.table)).toEqual(["new_anfrage", "contact"]);
    });
});
