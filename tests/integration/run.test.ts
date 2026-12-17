/**
 * Running a plan: the records of the preview are created level by level against the fake
 * writer, which answers like Dataverse (see the write contract).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, connect, emptyScenario, setCount, setField, setStatus, type Scenario } from "../../src/core/plan";
import type { DataverseWriter } from "../../src/core/ports";
import { executeRun, type RunEvent } from "../../src/core/run";
import { singlesOnly } from "../support/singlesOnly";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage", "opportunity", "task"]) tables[table] = await loadTableDetail(client, table);
});

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** Two customers, three brokers and two requests per customer, each request with one broker assigned. */
function plan(): Scenario {
    let s = emptyScenario();
    s = setCount(addNode(s, "contact", { x: 0, y: 0 }).scenario, "n1", 2);
    s = setCount(addNode(s, "contact", { x: 0, y: 0 }).scenario, "n2", 3);
    s = setCount(addNode(s, "new_anfrage", { x: 0, y: 0 }).scenario, "n3", 2);
    s = ok(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    return ok(connect(s, { from: "n3", column: "new_vermittlerid", to: "n2" }, tables.new_anfrage?.lookups ?? []));
}

/** `host` is what the run talks to when that is not the fake itself, e.g. the fake without its batch methods. */
async function run(
    scenario: Scenario,
    writer = createFakeDataverseWriter(),
    options: { signal?: AbortSignal; onEvent?: (e: RunEvent) => void; host?: DataverseWriter } = {},
) {
    const events: RunEvent[] = [];
    const result = await executeRun(scenario, tables, options.host ?? writer, {
        seed: 7,
        now,
        signal: options.signal,
        onEvent: (event) => {
            events.push(event);
            options.onEvent?.(event);
        },
    });
    return { result, events, writer };
}

function fail(what: string): never {
    throw new Error(`missing ${what}`);
}

const key = (nodeId: string, number: number) => `${nodeId}#${String(number)}`;

describe("run", () => {
    it("creates every record of the preview and binds each lookup to the record created for it", async () => {
        const { result, events, writer } = await run(plan());
        expect(result).toMatchObject({ created: 9, failed: 0, skipped: 0, aborted: false });

        const ids = new Map(events.flatMap((e) => (e.outcome === "created" ? [[key(e.nodeId, e.number), e.id] as const] : [])));
        const { runId, records } = previewRun(plan(), tables, { seed: 7, now });
        expect(result.runId).toBe(runId);
        for (const record of records) {
            const stored = writer.records.get(ids.get(key(record.nodeId, record.number)) ?? "");
            expect(stored?.values).toMatchObject(record.values);
            for (const [column, link] of Object.entries(record.links)) {
                const nav = tables.new_anfrage?.lookups.find((l) => l.column === column)?.targets[0]?.navigationProperty ?? "";
                expect(stored?.values[`${nav}@odata.bind`]).toBe(`/contacts(${ids.get(key(link.nodeId, link.number)) ?? ""})`);
            }
        }
    });

    it("creates parents before the records that point to them", async () => {
        const { writer } = await run(plan());
        const tablesInOrder = writer.requests.map((r) => r.table);
        expect(tablesInOrder.lastIndexOf("contact")).toBeLessThan(tablesInOrder.indexOf("new_anfrage"));
    });

    it("sets a status of the active state on create and moves to an inactive state with one update", async () => {
        let s = setCount(addNode(emptyScenario(), "account", { x: 0, y: 0 }).scenario, "n1", 1);
        s = addNode(s, "account", { x: 0, y: 0 }).scenario;
        s = ok(setStatus(s, "n1", { state: 0, reason: 1 }, tables.account?.columns ?? []));
        s = ok(setStatus(s, "n2", { state: 1, reason: 2 }, tables.account?.columns ?? []));
        const { result, writer } = await run(s);

        expect(result.failed).toBe(0);
        // Both accounts go in one request; the one that ends inactive needs one more.
        expect(writer.requests.map((r) => [r.method, r.size ?? r.values.statecode])).toEqual([
            ["createMany", 2],
            ["update", 1],
        ]);
        expect([...writer.records.values()].map((r) => [r.state, r.reason])).toEqual([
            [0, 1],
            [1, 2],
        ]);
    });

    it("reports a failed record with the Dataverse message and skips the records that point to it", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("contact", "Der Datensatz ist gesperrt.");
        const { result, events } = await run(plan(), writer, { host: singlesOnly(writer) });

        expect(result).toMatchObject({ created: 6, failed: 1, skipped: 2 });
        expect(events.find((e) => e.outcome === "failed")).toMatchObject({ nodeId: "n1", number: 1, message: "Der Datensatz ist gesperrt." });
        expect(events.filter((e) => e.outcome === "skipped").map((e) => key(e.nodeId, e.number))).toEqual(["n3#1", "n3#2"]);
    });

    it("keeps a record whose status update failed, so the records pointing to it are still created", async () => {
        let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 1);
        s = ok(setStatus(s, "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));
        s = addNode(s, "new_anfrage", { x: 0, y: 0 }).scenario;
        s = ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
        const writer = createFakeDataverseWriter();
        writer.failNext("contact", "Statuswechsel nicht erlaubt.", "update");
        const { result, events } = await run(s, writer);

        expect(result).toMatchObject({ created: 1, failed: 1, skipped: 0 });
        expect(events[0]).toMatchObject({ outcome: "failed", message: "Statuswechsel nicht erlaubt." });
        expect(events[0]).toHaveProperty("id");
    });

    it("sends dates as Edm.Date to date-only columns and as UTC date-times to user-local columns", async () => {
        let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
        s = addNode(s, "opportunity", { x: 0, y: 0 }).scenario;
        s = addNode(s, "task", { x: 0, y: 0 }).scenario;
        const column = (table: string, name: string) => tables[table]?.columns.find((c) => c.logicalName === name) ?? fail(name);
        s = ok(setField(s, "n1", column("contact", "birthdate"), { kind: "fixed", value: "1990-05-17" }));
        s = ok(setField(s, "n2", column("opportunity", "estimatedclosedate"), { kind: "fixed", value: "2026-12-20" }));
        s = ok(setField(s, "n3", column("task", "scheduledend"), { kind: "fixed", value: "2026-12-16T10:30" }));
        const { result, writer } = await run(s);

        expect(result.failed).toBe(0);
        expect(writer.requests.map((r) => r.values.birthdate ?? r.values.estimatedclosedate ?? r.values.scheduledend)).toEqual([
            "1990-05-17",
            "2026-12-20T00:00:00Z",
            "2026-12-16T10:30:00Z",
        ]);
    });

    it("stops starting new records once the run is aborted", async () => {
        const controller = new AbortController();
        const { result, writer } = await run(plan(), undefined, { signal: controller.signal, onEvent: () => controller.abort() });

        expect(result.aborted).toBe(true);
        expect(writer.requests.length).toBeLessThan(9);
        expect(result.created).toBe(writer.records.size);
    });
});
