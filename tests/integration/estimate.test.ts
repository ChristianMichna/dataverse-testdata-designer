/**
 * Before a run starts, the tool says how many requests it will send, about how long that takes, how much of the
 * service protection allowance it uses and roughly how much storage the records take.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, associate, connect, emptyScenario, markExisting, setCount, setStatus, type Scenario } from "../../src/core/plan";
import { estimateRun } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "account", "opportunity", "new_anfrage", "product"]) tables[table] = await loadTableDetail(client, table);
});

function must(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

const cards = (table: string, count: number): Scenario => setCount(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, "n1", count);

describe("the estimate of a run", () => {
    it("counts one request per 100 records on a host with batches, one per record without", () => {
        const plan = cards("contact", 1000);
        expect(estimateRun(plan, tables, { batches: true }).requests).toMatchObject({ creates: 10, total: 10 });
        expect(estimateRun(plan, tables, { batches: false }).requests).toMatchObject({ creates: 1000, total: 1000 });
        expect(estimateRun(plan, tables, { batches: true }).records).toBe(1000);
    });

    it("sends the records of one table and level together, and a level after the one before", () => {
        const accounts = cards("account", 3);
        const withContacts = must(
            connect(
                addNode(accounts, "contact", { x: 300, y: 0 }).scenario,
                { from: "n2", column: "parentcustomerid", to: "n1" },
                tables.contact?.lookups ?? [],
            ),
        );
        const estimate = estimateRun(setCount(withContacts, "n2", 40), tables, { batches: true });
        // 3 accounts, then 3 x 40 contacts.
        expect(estimate.records).toBe(123);
        expect(estimate.requests.creates).toBe(1 + 2);
    });

    it("adds the requests of the status steps: one per 100 records for an update, one per record for a message", () => {
        const inactive = must(setStatus(cards("contact", 250), "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));
        expect(estimateRun(inactive, tables, { batches: true }).requests).toMatchObject({ creates: 3, statusSteps: 3 });
        const won = must(setStatus(cards("opportunity", 250), "n1", { state: 1, reason: 3 }, tables.opportunity?.columns ?? []));
        expect(estimateRun(won, tables, { batches: true }).requests.statusSteps).toBe(250);
    });

    it("counts a read for each card for an existing record, and creates nothing for it", () => {
        const plan = must(markExisting(cards("account", 1), "n1", true));
        expect(estimateRun(plan, tables, { batches: true })).toMatchObject({ records: 0, requests: { reads: 1, creates: 0 } });
    });

    it("counts one request for every pair of records linked many to many", () => {
        let plan = setCount(addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario, "n1", 4);
        plan = setCount(addNode(plan, "product", { x: 300, y: 0 }).scenario, "n2", 3);
        const linked = associate(plan, { from: "n1", to: "n2", relationship: "new_anfrage_product", mode: "all" }, tables);
        if (!linked.ok) throw new Error(linked.error);
        expect(estimateRun(linked.scenario, tables, { batches: true }).requests).toMatchObject({ creates: 2, links: 12, total: 14 });
    });

    it("is faster in batches, and says how much of the five-minute allowance the run uses", () => {
        const plan = { ...cards("contact", 1000), scale: 20 };
        const batched = estimateRun(plan, tables, { batches: true });
        const singles = estimateRun(plan, tables, { batches: false });
        expect(batched.seconds).toBeLessThan(singles.seconds);
        expect(batched.limitShare).toBeLessThan(0.1);
        // 20,000 single requests, four at a time, come close to the 6,000 a user may send in five minutes.
        expect(singles.limitShare).toBeGreaterThan(0.5);
    });

    it("gives a rough size in storage that grows with the records", () => {
        const small = estimateRun(cards("contact", 100), tables, { batches: true }).storageBytes;
        const large = estimateRun({ ...cards("contact", 1000), scale: 10 }, tables, { batches: true }).storageBytes;
        expect(large).toBeGreaterThan(small * 50);
        expect(large / 10000).toBeGreaterThanOrEqual(1024);
        expect(large / 10000).toBeLessThanOrEqual(4096);
    });
});
