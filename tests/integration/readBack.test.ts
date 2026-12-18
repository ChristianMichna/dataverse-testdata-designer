/**
 * After a run: the calculated and rollup columns Dataverse works out itself, read back for the first records of each card,
 * with the rollups worked out first when asked. The fake computes nothing, the tests plant the values it would hold.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import type { DataverseClient } from "../../src/core/ports";
import { addNode, connect, emptyScenario, setCount, type Scenario } from "../../src/core/plan";
import { computedColumnsOf, executeRun, readBack, READ_BACK_RECORDS, type CreatedEvent, type RunEvent } from "../../src/core/run";
import { singlesOnly } from "../support/singlesOnly";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-18T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

/** Two contacts, and `requests` requests for each of them. */
function plan(requests: number): Scenario {
    let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 2);
    s = setCount(addNode(s, "new_anfrage", { x: 400, y: 0 }).scenario, "n2", requests);
    const linked = connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []);
    if (!linked.ok) throw new Error(linked.error);
    return linked.scenario;
}

async function ran(scenario: Scenario) {
    const writer = createFakeDataverseWriter();
    const events: RunEvent[] = [];
    await executeRun(scenario, tables, singlesOnly(writer), { seed: 3, now, onEvent: (e) => events.push(e) });
    const created = events.filter((e): e is CreatedEvent => e.outcome === "created");
    const client = createFakeDataverseClient(undefined, writer);
    return { writer, client, created };
}

describe("the calculated and rollup columns of a table", () => {
    it("are marked by the metadata, apart from the columns a card can be filled with", () => {
        expect(computedColumnsOf(tables.new_anfrage as TableDetail)).toEqual([
            { logicalName: "new_positionen", displayName: "Positionen", computed: "rollup" },
            { logicalName: "new_titel", displayName: "Titel", computed: "calculated" },
        ]);
        expect(computedColumnsOf(tables.contact as TableDetail)).toEqual([]);
    });
});

describe("reading back after a run", () => {
    it("reads the computed columns of the first records of each card that has some, and says how many were created", async () => {
        const { writer, client, created } = await ran(plan(4));
        for (const e of created) if (e.nodeId === "n2") writer.compute(e.id, { new_positionen: e.number, new_titel: `Titel ${String(e.number)}` });
        const result = await readBack(client, plan(4), tables, created, { recalculate: false });
        expect(result.problems).toEqual([]);
        // Only the requests card has computed columns, and 2 contacts x 4 requests were created.
        expect(result.cards).toHaveLength(1);
        const [card] = result.cards;
        expect(card).toMatchObject({ nodeId: "n2", table: "new_anfrage", created: 8 });
        expect(card?.records).toHaveLength(READ_BACK_RECORDS);
        expect(card?.records.map((r) => [r.number, r.values.new_positionen, r.values.new_titel])).toEqual([
            [1, 1, "Titel 1"],
            [2, 2, "Titel 2"],
            [3, 3, "Titel 3"],
            [4, 4, "Titel 4"],
            [5, 5, "Titel 5"],
        ]);
    });

    it("works out the rollups of a record before it reads it, when asked", async () => {
        const { client, created } = await ran(plan(1));
        const before = client.requests.length;
        const result = await readBack(client, plan(1), tables, created, { recalculate: true });
        expect(result.problems).toEqual([]);
        const sent = client.requests.slice(before);
        const first = created.find((e) => e.nodeId === "n2");
        const calls = sent.filter((u) => u.startsWith("CalculateRollupField("));
        expect(calls).toHaveLength(2);
        expect(decodeURIComponent(calls[0] ?? "")).toContain(`"@odata.id":"new_anfrages(${first?.id ?? ""})"`);
        expect(calls[0]).toContain("@p2='new_positionen'");
        // Every record is worked out before it is read.
        const firstRead = sent.findIndex((u) => u.includes(`(${first?.id ?? ""})?$select=`));
        expect(sent.findIndex((u) => u.startsWith("CalculateRollupField("))).toBeLessThan(firstRead);
    });

    it("sends no rollup function when it is not asked for", async () => {
        const { client, created } = await ran(plan(1));
        await readBack(client, plan(1), tables, created, { recalculate: false });
        expect(client.requests.some((u) => u.startsWith("CalculateRollupField("))).toBe(false);
    });

    it("reports a record Dataverse cannot read and still returns the others", async () => {
        const { writer, client, created } = await ran(plan(2));
        const [victim] = created.filter((e) => e.nodeId === "n2");
        writer.records.delete(victim?.id ?? "");
        const result = await readBack(client, plan(2), tables, created, { recalculate: false });
        expect(result.problems).toHaveLength(1);
        expect(result.problems[0]).toMatchObject({ nodeId: "n2", number: victim?.number, step: "read" });
        expect(result.problems[0]?.reason).toContain("Does Not Exist");
        // The record that could not be read is left out, not shown with empty values.
        expect(result.cards[0]?.records).toHaveLength(3);
    });

    it("reports a rollup that cannot be worked out (it needs a privilege) and still reads the records", async () => {
        const { client, created } = await ran(plan(1));
        const refusing: DataverseClient = {
            ...client,
            getJson: (url) =>
                url.startsWith("CalculateRollupField(") ? Promise.reject(new Error("Principal user is missing the privilege")) : client.getJson(url),
        };
        const result = await readBack(refusing, plan(1), tables, created, { recalculate: true });
        expect(result.problems).toHaveLength(2);
        expect(result.problems[0]).toMatchObject({ step: "recalculate", column: "new_positionen" });
        expect(result.problems[0]?.reason).toContain("Principal user is missing the privilege");
        // Listed by card and record number, however the reads happened to finish.
        expect(result.problems.map((p) => p.number)).toEqual([1, 2]);
        expect(result.cards[0]?.records).toHaveLength(2);
    });

    it("reads nothing for a plan without computed columns", async () => {
        const writer = createFakeDataverseWriter();
        const events: RunEvent[] = [];
        const scenario = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 2);
        await executeRun(scenario, tables, singlesOnly(writer), { seed: 3, now, onEvent: (e) => events.push(e) });
        const client = createFakeDataverseClient(undefined, writer);
        const before = client.requests.length;
        const result = await readBack(
            client,
            scenario,
            tables,
            events.filter((e): e is CreatedEvent => e.outcome === "created"),
            { recalculate: true },
        );
        expect(result).toEqual({ cards: [], problems: [] });
        expect(client.requests.length).toBe(before);
    });
});
