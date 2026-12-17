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
    for (const table of ["account", "contact", "new_anfrage", "opportunity"]) tables[table] = await loadTableDetail(client, table);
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
        // One event per record, each with its own id and the number it has in its card.
        expect(new Set(events.map((e) => (e.outcome === "created" ? e.id : ""))).size).toBe(250);
        expect(events.map((e) => e.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 250 }, (_, i) => i + 1));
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

    it("is not sent again when the answer is a timeout: the records may exist already", async () => {
        const writer = createFakeDataverseWriter();
        const timedOut: DataverseWriter = { ...singlesOnly(writer), createMany: () => Promise.reject(new Error("The request timed out.")) };
        const { result, events } = await run(contacts(30), timedOut);
        expect(result).toMatchObject({ created: 0, failed: 30 });
        expect(events.every((e) => e.outcome === "failed" && e.message === "The request timed out.")).toBe(true);
        expect(countOf(writer, "create")).toBe(0);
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
        const result = await executeRun(contacts(1000), tables, aborting, { seed: 7, now, signal: controller.signal });
        expect(result.aborted).toBe(true);
        expect(result.created).toBeGreaterThanOrEqual(100);
        expect(result.created).toBeLessThan(1000);
        expect(result.created % 100).toBe(0);
    });
});
