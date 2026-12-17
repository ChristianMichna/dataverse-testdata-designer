/**
 * A run on a host that can create and update many records in one request (PPTB createMultiple and
 * updateMultiple): the requests, what a failure does to a batch, and the fallback to single requests.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter, type FakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, connect, emptyScenario, setCount, setStatus, type Scenario } from "../../src/core/plan";
import type { DataverseWriter } from "../../src/core/ports";
import { executeRun, type RunEvent } from "../../src/core/run";
import { singlesOnly } from "../support/singlesOnly";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-17T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage", "opportunity", "quote"]) tables[table] = await loadTableDetail(client, table);
});

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

const contacts = (count: number) => setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", count);

async function run(scenario: Scenario, writer: DataverseWriter) {
    const events: RunEvent[] = [];
    const result = await executeRun(scenario, tables, writer, { seed: 7, now, onEvent: (e) => events.push(e) });
    return { result, events };
}

const countOf = (writer: FakeDataverseWriter, method: string) => writer.requests.filter((r) => r.method === method).length;

describe("creating", () => {
    it("sends 250 records of one card as three requests of at most 100", async () => {
        const writer = createFakeDataverseWriter();
        const { result, events } = await run(contacts(250), writer);
        expect(result).toMatchObject({ created: 250, failed: 0, skipped: 0 });
        expect(writer.requests.filter((r) => r.method === "createMany").map((r) => r.size)).toEqual([100, 100, 50]);
        expect(countOf(writer, "create")).toBe(0);
        expect(writer.records.size).toBe(250);
        // Each event carries the id of its own record, and a batch reports its records in the order they were sent.
        for (const event of events) {
            if (event.outcome !== "created") throw new Error("every record should be created");
            expect(Object.values(writer.records.get(event.id)?.values ?? {})).toContain(event.name);
        }
        expect(new Set(events.map((e) => e.number)).size).toBe(250);
        const breaks = events.filter((e, i) => i > 0 && e.number !== (events[i - 1]?.number ?? 0) + 1).length;
        expect(breaks).toBeLessThanOrEqual(2);
    });

    it("creates the same records with single requests on a host without batches", async () => {
        const writer = createFakeDataverseWriter();
        const { result } = await run(contacts(30), singlesOnly(writer));
        expect(result).toMatchObject({ created: 30, failed: 0 });
        expect(countOf(writer, "create")).toBe(30);
        expect(countOf(writer, "createMany")).toBe(0);
    });

    it("binds records to the parents an earlier level created", async () => {
        let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 3);
        s = setCount(addNode(s, "contact", { x: 0, y: 0 }).scenario, "n2", 2);
        s = setCount(addNode(s, "new_anfrage", { x: 0, y: 0 }).scenario, "n3", 40);
        const lookups = tables.new_anfrage?.lookups ?? [];
        s = ok(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, lookups));
        s = ok(connect(s, { from: "n3", column: "new_vermittlerid", to: "n2" }, lookups));
        const writer = createFakeDataverseWriter();
        const { result } = await run(s, writer);
        // The fake only accepts a binding to a record that exists, so a wrong order would fail here.
        expect(result).toMatchObject({ created: 5 + 3 * 40, failed: 0, skipped: 0 });
        expect(countOf(writer, "createMany")).toBe(3);
    });
});

describe("extra headers", () => {
    const headers = { "MSCRM.BypassCustomPluginExecution": "true" };

    it("go with every request of a run: batches, updates and messages", async () => {
        const writer = createFakeDataverseWriter();
        let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 5);
        s = ok(setStatus(s, "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));
        s = setCount(addNode(s, "opportunity", { x: 0, y: 0 }).scenario, "n2", 2);
        s = ok(setStatus(s, "n2", { state: 1, reason: 3 }, tables.opportunity?.columns ?? []));
        const result = await executeRun(s, tables, writer, { seed: 7, now, headers });
        expect(result).toMatchObject({ created: 7, failed: 0 });
        expect(new Set(writer.requests.map((r) => r.method))).toEqual(new Set(["createMany", "updateMany", "execute"]));
        expect(writer.requests.every((r) => r.headers === headers)).toBe(true);
    });

    it("go with the single requests of a host without batches, and with the fallback after a refused batch", async () => {
        const inactive = ok(setStatus(contacts(3), "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));

        const noBatches = createFakeDataverseWriter();
        await executeRun(inactive, tables, singlesOnly(noBatches), { seed: 7, now, headers });
        expect(new Set(noBatches.requests.map((r) => r.method))).toEqual(new Set(["create", "update"]));
        expect(noBatches.requests.every((r) => r.headers === headers)).toBe(true);

        const refused = createFakeDataverseWriter();
        const host: DataverseWriter = {
            ...refused,
            createMany: () => Promise.reject(Object.assign(new Error("Bad request"), { status: 400 })),
            updateMany: () => Promise.reject(Object.assign(new Error("Bad request"), { status: 400 })),
        };
        await executeRun(inactive, tables, host, { seed: 7, now, headers });
        expect(refused.requests.map((r) => r.method).sort()).toEqual(["create", "create", "create", "update", "update", "update"]);
        expect(refused.requests.every((r) => r.headers === headers)).toBe(true);
    });
});

describe("a rejected batch", () => {
    /** A writer whose batches reject when they hold a record with this last name; a single request rejects for that record only. */
    function pickyWriter(badName: string, answer: (names: string[]) => Error) {
        const writer = createFakeDataverseWriter();
        const nameOf = (record: Record<string, unknown>) => String(record.lastname);
        const batches: number[] = [];
        const picky: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: (table, records) => {
                batches.push(records.length);
                const names = records.map(nameOf);
                return names.includes(badName) ? Promise.reject(answer(names)) : writer.createMany(table, records);
            },
            create: (table, record) => (nameOf(record) === badName ? Promise.reject(new Error("That name is not allowed.")) : writer.create(table, record)),
        };
        return { writer, picky, batches };
    }

    it("is sent record by record, so only the bad record fails and keeps its own message", async () => {
        const probe = await run(contacts(250), createFakeDataverseWriter());
        const badName = probe.events.filter((e) => e.number === 130).map((e) => (e.outcome === "created" ? e.name : ""))[0] ?? "";
        // Prefix columns hold the whole name; the last name is what the picky writer compares.
        const { writer, picky, batches } = pickyWriter(badName, () => new Error("A record of this batch is not valid."));
        const { result, events } = await run(contacts(250), picky);
        expect(result).toMatchObject({ created: 249, failed: 1, skipped: 0 });
        const failed = events.find((e) => e.outcome === "failed");
        expect(failed).toMatchObject({ number: 130, message: "That name is not allowed." });
        expect(writer.records.size).toBe(249);
        // Batches go on after the bad one: 100, 100, 50 and no extra batch for the single requests.
        expect(batches).toEqual([100, 100, 50]);
    });

    it.each([
        ["a time-out message", new Error("The request timed out.")],
        ["a 500 without a helpful message", Object.assign(new Error("An unexpected error occurred."), { status: 500 })],
        ["a 502", Object.assign(new Error("Bad gateway"), { status: 502 })],
        ["a 408", Object.assign(new Error("Request Timeout"), { status: 408 })],
    ])("is not sent again after %s: the records may exist already", async (_name, error) => {
        const writer = createFakeDataverseWriter();
        const unsure: DataverseWriter = { ...singlesOnly(writer), createMany: () => Promise.reject(error) };
        const { result, events } = await run(contacts(30), unsure);
        expect(result).toMatchObject({ created: 0, failed: 30 });
        expect(events.every((e) => e.outcome === "failed" && e.message.startsWith(error.message) && e.message.includes("may exist"))).toBe(true);
        expect(countOf(writer, "create")).toBe(0);
    });

    it.each([
        ["a status of 400", Object.assign(new Error("Bad request"), { status: 400 })],
        ["numbers in the message that look like server errors", new Error("The name 'Firma 503' is longer than the 500 characters allowed.")],
    ])("is sent record by record after a refusal with %s", async (_name, error) => {
        const writer = createFakeDataverseWriter();
        const refused: DataverseWriter = { ...singlesOnly(writer), createMany: () => Promise.reject(error) };
        const { result } = await run(contacts(30), refused);
        expect(result).toMatchObject({ created: 30, failed: 0 });
        expect(countOf(writer, "create")).toBe(30);
    });

    it("fails all records when Dataverse answers with another number of ids, and creates none again", async () => {
        const writer = createFakeDataverseWriter();
        const wrong: DataverseWriter = { ...singlesOnly(writer), createMany: async (table, records) => (await writer.createMany(table, records)).slice(1) };
        const { result, events } = await run(contacts(30), wrong);
        expect(result).toMatchObject({ created: 0, failed: 30 });
        expect(events[0]).toMatchObject({ outcome: "failed", message: "Dataverse answered 30 records with 29 results." });
        expect(countOf(writer, "create")).toBe(0);
    });

    it("sends the rest of a rejected batch no further once the run is aborted", async () => {
        const writer = createFakeDataverseWriter();
        const controller = new AbortController();
        let singles = 0;
        const refusing: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: () => Promise.reject(Object.assign(new Error("Bad request"), { status: 400 })),
            create: async (table, record) => {
                if (++singles === 10) controller.abort();
                return writer.create(table, record);
            },
        };
        const result = await executeRun(contacts(100), tables, refusing, { seed: 7, now, signal: controller.signal });
        expect(result.aborted).toBe(true);
        // Up to four requests are in flight when the abort comes; everything after them is not sent and reported as failed.
        expect(singles).toBeLessThanOrEqual(14);
        expect(result.created + result.failed).toBe(100);
        expect(result.failed).toBeGreaterThanOrEqual(86);
    });

    it("is given up for the table when every record of it works on its own", async () => {
        const writer = createFakeDataverseWriter();
        let batches = 0;
        const refusing: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: () => {
                batches++;
                return Promise.reject(new Error("The operation is not supported."));
            },
        };
        const { result } = await run(contacts(1000), refusing);
        expect(result).toMatchObject({ created: 1000, failed: 0 });
        // The batches already in flight are refused and their records go one by one; the later ones are not tried as batches.
        expect(batches).toBeLessThanOrEqual(4);
        expect(countOf(writer, "create")).toBe(1000);
    });
});

describe("status", () => {
    const withStatus = (table: string, node: string, count: number, state: number, reason: number) => {
        const s = setCount(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, node, count);
        return ok(setStatus(s, node, { state, reason }, tables[table]?.columns ?? []));
    };

    it("takes 30 inactive contacts there with one update request", async () => {
        const writer = createFakeDataverseWriter();
        const { result } = await run(withStatus("contact", "n1", 30, 1, 2), writer);
        expect(result).toMatchObject({ created: 30, failed: 0 });
        expect(countOf(writer, "createMany")).toBe(1);
        expect(countOf(writer, "updateMany")).toBe(1);
        expect(countOf(writer, "update")).toBe(0);
        expect([...writer.records.values()].every((r) => r.state === 1 && r.reason === 2)).toBe(true);
    });

    it("sets an initial-state reason on the create and sends no update", async () => {
        const writer = createFakeDataverseWriter();
        await run(withStatus("contact", "n1", 5, 0, 1), writer);
        expect(countOf(writer, "updateMany") + countOf(writer, "update")).toBe(0);
    });

    it("sends a message per record, since messages cannot be batched, and still creates in one request", async () => {
        const writer = createFakeDataverseWriter();
        const { result } = await run(withStatus("opportunity", "n1", 6, 1, 3), writer);
        expect(result).toMatchObject({ created: 6, failed: 0 });
        expect(countOf(writer, "createMany")).toBe(1);
        expect(countOf(writer, "execute")).toBe(6);
    });

    it("updates record by record when the batch update is refused", async () => {
        const writer = createFakeDataverseWriter();
        const refusing: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: (t, r) => writer.createMany(t, r),
            updateMany: () => Promise.reject(new Error("The record is locked.")),
        };
        const { result, events } = await run(withStatus("contact", "n1", 3, 1, 2), refusing);
        expect(result).toMatchObject({ created: 3, failed: 0 });
        expect(events.every((e) => e.outcome === "created")).toBe(true);
        expect(countOf(writer, "update")).toBe(3);
    });
});

describe("status steps that fail", () => {
    const withStatus = (table: string, count: number, state: number, reason: number) => {
        const s = setCount(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, "n1", count);
        return ok(setStatus(s, "n1", { state, reason }, tables[table]?.columns ?? []));
    };

    it("marks only the record whose own update fails, after a refused batch update", async () => {
        const writer = createFakeDataverseWriter();
        let updates = 0;
        const host: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: (t, r) => writer.createMany(t, r),
            updateMany: () => Promise.reject(Object.assign(new Error("Bad request"), { status: 400 })),
            update: (t, id, values) => (++updates === 2 ? Promise.reject(new Error("This record is locked.")) : writer.update(t, id, values)),
        };
        const { result, events } = await run(withStatus("contact", 3, 1, 2), host);
        expect(result).toMatchObject({ created: 2, failed: 1 });
        const failed = events.filter((e) => e.outcome === "failed");
        expect(failed).toHaveLength(1);
        // The record exists, so it keeps its id and the records pointing to it can still be created.
        expect(failed[0]).toMatchObject({ message: "This record is locked.", id: expect.any(String) as string });
    });

    it("sends a batch update that timed out record by record: doing an update twice changes nothing", async () => {
        const writer = createFakeDataverseWriter();
        const host: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: (t, r) => writer.createMany(t, r),
            updateMany: () => Promise.reject(new Error("The request timed out.")),
        };
        const { result } = await run(withStatus("contact", 3, 1, 2), host);
        expect(result).toMatchObject({ created: 3, failed: 0 });
        expect(countOf(writer, "update")).toBe(3);
    });

    it("gives a record whose first step failed no second step", async () => {
        // A won quote is activated with an update first and won with a message second.
        const writer = createFakeDataverseWriter();
        let updates = 0;
        const host: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: (t, r) => writer.createMany(t, r),
            updateMany: () => Promise.reject(Object.assign(new Error("Bad request"), { status: 400 })),
            update: (t, id, values) => (++updates === 2 ? Promise.reject(new Error("Cannot activate.")) : writer.update(t, id, values)),
        };
        const { result } = await run(withStatus("quote", 3, 2, 4), host);
        expect(result).toMatchObject({ created: 2, failed: 1 });
        expect(countOf(writer, "execute")).toBe(2);
    });

    it("reports the record whose message fails and goes on with the others", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("opportunity", "The opportunity cannot be won.", "execute");
        const { result, events } = await run(withStatus("opportunity", 4, 1, 3), writer);
        expect(result).toMatchObject({ created: 3, failed: 1 });
        expect(events.find((e) => e.outcome === "failed")).toMatchObject({ message: "The opportunity cannot be won.", id: expect.any(String) as string });
    });

    it("sends no further batch update once the run is aborted", async () => {
        const writer = createFakeDataverseWriter();
        const controller = new AbortController();
        let batches = 0;
        const host: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: (t, r) => writer.createMany(t, r),
            updateMany: async (t, r) => {
                batches++;
                await writer.updateMany(t, r);
                controller.abort();
            },
        };
        // Two cards of one table that end in different statuses, so their steps differ and take several update requests.
        let s = setCount(addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario, "n1", 3);
        s = setCount(addNode(s, "new_anfrage", { x: 0, y: 0 }).scenario, "n2", 3);
        s = ok(setStatus(s, "n1", { state: 1, reason: 2 }, tables.new_anfrage?.columns ?? []));
        s = ok(setStatus(s, "n2", { state: 1, reason: 100000001 }, tables.new_anfrage?.columns ?? []));
        const result = await executeRun(s, tables, host, { seed: 7, now, signal: controller.signal });
        expect(batches).toBe(1);
        // The records exist, but their status was not set: they are reported as failed, with the reason.
        expect(result).toMatchObject({ created: 0, failed: 6, aborted: true });
    });

    it("sends no further steps once the run is aborted, and says so", async () => {
        const writer = createFakeDataverseWriter();
        const controller = new AbortController();
        const host: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: async (t, r) => {
                const ids = await writer.createMany(t, r);
                controller.abort();
                return ids;
            },
        };
        const result = await executeRun(withStatus("opportunity", 4, 1, 3), tables, host, { seed: 7, now, signal: controller.signal });
        expect(result).toMatchObject({ created: 0, failed: 4, aborted: true });
        expect(countOf(writer, "execute")).toBe(0);
    });
});

describe("aborting", () => {
    it("stops before the next batch while the one in flight finishes", async () => {
        const writer = createFakeDataverseWriter();
        const controller = new AbortController();
        const aborting: DataverseWriter = {
            ...singlesOnly(writer),
            createMany: async (table, records) => {
                const ids = await writer.createMany(table, records);
                controller.abort();
                return ids;
            },
        };
        const events: RunEvent[] = [];
        const result = await executeRun(contacts(1000), tables, aborting, { seed: 7, now, signal: controller.signal, onEvent: (e) => events.push(e) });
        expect(result.aborted).toBe(true);
        expect(result.created).toBeGreaterThanOrEqual(100);
        expect(result.created).toBeLessThan(1000);
        expect(result.created % 100).toBe(0);
        // Groups that were never started report nothing: what is reported is what was started.
        expect(events).toHaveLength(result.created + result.failed + result.skipped);
    });
});
