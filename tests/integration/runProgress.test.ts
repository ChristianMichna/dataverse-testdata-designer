/**
 * What the run store shows while a run is on its way: progress arrives in a few updates, not one per record,
 * and nothing is lost when the run ends, fails or is aborted.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createPlanStore } from "../../src/app/planStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import type { DataverseWriter } from "../../src/core/ports";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

async function planWithContacts(cards: number, perCard: number) {
    const plan = createPlanStore(createTableDetails(createFakeDataverseClient()), memoryFiles().files, en.defaults);
    for (let i = 1; i <= cards; i++) {
        await plan.getState().addTable("contact", { x: i * 10, y: 0 });
        plan.getState().setCount(`n${i}`, perCard);
    }
    return plan;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("run progress", () => {
    it("reports 20000 records in a handful of updates and keeps every one of them", async () => {
        const run = createRunStore(createFakeDataverseWriter(), await planWithContacts(20, 1000));
        let updates = 0;
        run.subscribe(() => updates++);
        await run.getState().start();
        expect(run.getState()).toMatchObject({ status: "finished", created: 20000, total: 20000 });
        expect(run.getState().records).toHaveLength(20000);
        expect(run.getState().recent).toHaveLength(50);
        expect(updates).toBeLessThan(50);
    });

    it("shows the records created so far while the rest is still on its way", async () => {
        const fake = createFakeDataverseWriter();
        let holdBack = false;
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const writer: DataverseWriter = {
            ...fake,
            create: fake.create.bind(fake),
            update: fake.update.bind(fake),
            execute: fake.execute.bind(fake),
            associate: fake.associate.bind(fake),
            createMany: async (table, records, headers) => {
                if (holdBack) await gate;
                holdBack = true; // the first batch goes through at once, the next ones wait
                return fake.createMany(table, records, headers);
            },
        };
        const run = createRunStore(writer, await planWithContacts(1, 250));
        const running = run.getState().start();
        await wait(250);
        expect(run.getState()).toMatchObject({ status: "running", created: 100 });
        release();
        await running;
        expect(run.getState()).toMatchObject({ status: "finished", created: 250 });
    });

    it("keeps the progress of an aborted run", async () => {
        const run = createRunStore(createFakeDataverseWriter(), await planWithContacts(5, 1000));
        const running = run.getState().start();
        await wait(0);
        run.getState().abort();
        await running;
        const state = run.getState();
        expect(state.status).toBe("finished");
        expect(state.records).toHaveLength(state.created);
        expect(state.created + state.failures.length).toBeLessThanOrEqual(5000);
    });
});
