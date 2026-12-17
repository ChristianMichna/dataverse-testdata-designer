/**
 * How many requests the tool sends and how many are in flight at once, against the fake environment
 * through the governor. These numbers are a budget, not a specification: a change that raises them has to say why,
 * and one that lowers them updates them.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createGovernor } from "../../src/core/governor";
import { loadTableDetail } from "../../src/core/metadata";
import { addNode, emptyScenario, setCount } from "../../src/core/plan";
import { executeRun } from "../../src/core/run";
import { httpError, newStats, simulate, virtualClock } from "../support/simulatedHost";

const TABLES = ["account", "contact", "opportunity", "task", "incident", "lead", "quote", "salesorder", "systemuser", "team", "pricelevel", "new_anfrage"];

function governed(reject?: (call: number) => Error | undefined) {
    const clock = virtualClock();
    const governor = createGovernor({ now: clock.now, sleep: clock.sleep, random: () => 1 });
    const base = createFakeDataverseClient();
    const readStats = newStats();
    const client = governor.client({ getEnvironment: () => base.getEnvironment(), getJson: simulate((url: string) => base.getJson(url), readStats, clock) });
    const fake = createFakeDataverseWriter();
    const writeStats = newStats();
    const writer = governor.writer({
        create: simulate((table: string, record: Record<string, unknown>) => fake.create(table, record), writeStats, clock, reject),
        update: (table, id, record) => fake.update(table, id, record),
        execute: (action) => fake.execute(action),
        associate: (link) => fake.associate(link),
        delete: (table, id) => fake.delete(table, id),
    });
    return { clock, client, writer, fake, readStats, writeStats };
}

describe("metadata", () => {
    it("loads a table with 19 requests, and twelve tables at once never put more than eight in flight", async () => {
        const { client, readStats } = governed();
        const details = await Promise.all(TABLES.map((table) => loadTableDetail(client, table)));
        expect(details).toHaveLength(TABLES.length);
        expect(readStats.calls).toBe(TABLES.length * 19);
        expect(readStats.maxInFlight).toBe(8);
    });
});

describe("a run", () => {
    it("creates every record even when Dataverse throttles a request in the middle", async () => {
        const { client, writer, fake, writeStats, clock } = governed((call) => (call === 7 ? httpError(429, { retryAfter: 3 }) : undefined));
        const contact = await loadTableDetail(client, "contact");
        const scenario = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 20);
        const result = await executeRun(scenario, { contact }, writer, { seed: 1, now: new Date("2026-12-17T09:00:00Z") });
        expect(result).toMatchObject({ created: 20, failed: 0, skipped: 0 });
        expect(fake.records.size).toBe(20);
        expect(writeStats.calls).toBe(21);
        expect(clock.sleeps).toEqual([3000]);
    });
});
