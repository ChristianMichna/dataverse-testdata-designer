/**
 * Continuing a run that was aborted or had failures: only what is missing is created, with the same run id, the same
 * generated values and no duplicates; records whose status steps failed get only those steps again, and a link that is
 * made is not made twice.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, associate, connect, emptyScenario, setCount, setStatus, type Scenario } from "../../src/core/plan";
import { executeRun, recordKey, type CreatedEvent, type FailureEvent, type ResumeState, type RunEvent } from "../../src/core/run";
import { singlesOnly } from "../support/singlesOnly";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-17T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage", "product"]) tables[table] = await loadTableDetail(client, table);
});

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** What a continued run needs from the events of the part before it. */
const resumeStateOf = (created: CreatedEvent[], failures: FailureEvent[]): ResumeState => ({
    done: new Map(created.map((e) => [recordKey(e), e.id])),
    statusOnly: new Map(failures.flatMap((f) => (f.outcome === "failed" && f.id && !f.link ? [[recordKey(f), f.id] as const] : []))),
});

const contacts = (count: number) => setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", count);

/** Two runs of the same plan with the same seed and time, the second one continuing the first. */
async function runAndContinue(scenario: Scenario, first: ReturnType<typeof createFakeDataverseWriter>, options: { signal?: AbortSignal } = {}) {
    const events: RunEvent[] = [];
    const linked = new Set<string>();
    const run = { seed: 7, now, linked };
    await executeRun(scenario, tables, singlesOnly(first), { ...run, ...options, onEvent: (e) => events.push(e) });
    const created = events.flatMap((e) => (e.outcome === "created" ? [e] : []));
    const failures = events.flatMap((e) => (e.outcome === "created" ? [] : [e]));
    const again: RunEvent[] = [];
    const result = await executeRun(scenario, tables, singlesOnly(first), {
        ...run,
        resume: resumeStateOf(created, failures),
        onEvent: (e) => again.push(e),
    });
    return { events, again, result };
}

describe("continuing a run", () => {
    it("creates only the record that failed, with the name it would have had", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        const { events, again, result } = await runAndContinue(contacts(3), writer);
        expect(events.filter((e) => e.outcome === "failed")).toHaveLength(1);
        expect(result).toMatchObject({ created: 1, failed: 0, skipped: 0 });
        expect(writer.records.size).toBe(3);
        // The three names are the three the plan gives: the same run id and numbers, none twice.
        const names = [...writer.records.values()].map((r) => Object.values(r.values).find((v) => String(v).startsWith("TDG-")));
        expect(new Set(names).size).toBe(3);
        expect(again).toHaveLength(1);
        expect(again[0]).toMatchObject({ outcome: "created", number: (events.find((e) => e.outcome === "failed") as RunEvent).number });
    });

    it("creates what an abort left out, and the children of a parent that was never created", async () => {
        const writer = createFakeDataverseWriter();
        const controller = new AbortController();
        const plan = ok(
            connect(
                setCount(addNode(contacts(6), "new_anfrage", { x: 300, y: 0 }).scenario, "n2", 1),
                { from: "n2", column: "new_kundeid", to: "n1" },
                tables.new_anfrage?.lookups ?? [],
            ),
        );
        // The abort comes with the first created record: the rest of the single requests is not sent.
        const events: RunEvent[] = [];
        const run = { seed: 7, now };
        await executeRun(plan, tables, singlesOnly(writer), { ...run, signal: controller.signal, onEvent: (e) => (events.push(e), controller.abort()) });
        expect(writer.records.size).toBeLessThan(12);
        const created = events.flatMap((e) => (e.outcome === "created" ? [e] : []));
        const failures = events.flatMap((e) => (e.outcome === "created" ? [] : [e]));
        const result = await executeRun(plan, tables, singlesOnly(writer), { ...run, resume: resumeStateOf(created, failures) });
        expect(result).toMatchObject({ failed: 0, skipped: 0, aborted: false });
        // 6 contacts and a request for each, every one exactly once.
        expect(writer.records.size).toBe(12);
        const requests = [...writer.records.values()].filter((r) => r.table === "new_anfrage");
        expect(new Set(requests.map((r) => JSON.stringify(Object.entries(r.values).filter(([k]) => k.endsWith("@odata.bind"))))).size).toBe(6);
    });

    it("sends only the status steps again for a record that was created and could not be moved to its status", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("contact", "Der Dienst antwortet nicht.", "update");
        const plan = ok(setStatus(contacts(2), "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));
        const { events, again, result } = await runAndContinue(plan, writer);
        expect(events.find((e) => e.outcome === "failed")).toMatchObject({ id: expect.any(String) as string });
        expect(result).toMatchObject({ created: 1, failed: 0 });
        expect(again).toHaveLength(1);
        expect(writer.requests.filter((r) => r.method === "create")).toHaveLength(2);
        expect([...writer.records.values()].map((r) => r.values.statecode)).toEqual([1, 1]);
    });

    it("sends one batch for the missing records and the records that only need their status, on a host with batches", async () => {
        const writer = createFakeDataverseWriter();
        const plan = ok(setStatus(contacts(4), "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));
        // The first record is created but not moved to its status (the status request is refused as a whole and then
        // as singles: the first single is refused, the rest go through); the second is refused when it is created.
        const first: RunEvent[] = [];
        writer.failNext("contact", "Der Dienst antwortet nicht.", "updateMany");
        writer.failNext("contact", "Der Dienst antwortet nicht.", "update");
        const run = { seed: 7, now, linked: new Set<string>() };
        await executeRun(plan, tables, writer, { ...run, onEvent: (e) => first.push(e) });
        const created = first.flatMap((e) => (e.outcome === "created" ? [e] : []));
        const failures = first.flatMap((e) => (e.outcome === "created" ? [] : [e]));
        expect(failures.filter((f) => f.outcome === "failed" && f.id)).toHaveLength(1);
        const creates = writer.requests.filter((r) => r.method === "create" || r.method === "createMany").length;
        const again: RunEvent[] = [];
        const result = await executeRun(plan, tables, writer, { ...run, resume: resumeStateOf(created, failures), onEvent: (e) => again.push(e) });
        expect(result).toMatchObject({ created: 1, failed: 0 });
        // The record that exists is not sent again: nothing at all is created, its status steps are the only requests.
        expect(writer.requests.filter((r) => r.method === "create" || r.method === "createMany")).toHaveLength(creates);
        expect(writer.records.size).toBe(4);
        expect([...writer.records.values()].map((r) => r.values.statecode)).toEqual([1, 1, 1, 1]);
    });

    it("makes a link that failed, and none twice", async () => {
        const writer = createFakeDataverseWriter();
        let plan = setCount(addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario, "n1", 2);
        plan = setCount(addNode(plan, "product", { x: 300, y: 0 }).scenario, "n2", 2);
        plan = ok(associate(plan, { from: "n1", to: "n2", relationship: "new_anfrage_product", mode: "all" }, tables));
        writer.failNext("new_anfrage", "Die Verknüpfung wurde abgelehnt.", "associate");
        const { events, result } = await runAndContinue(plan, writer);
        expect(events.filter((e) => e.outcome === "failed")).toHaveLength(1);
        // Four pairs: three were made at first, the fourth now; the three are not tried again (that would be refused as a duplicate).
        expect(result).toMatchObject({ associated: 1, failed: 0 });
    });
});
