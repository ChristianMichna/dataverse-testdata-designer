/**
 * The run store continuing a run: what it keeps between the parts (records that exist but are not in their status yet,
 * links made), where it may continue, and what the run log shows afterwards.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createCleanupStore } from "../../src/app/cleanupStore";
import { createPlanStore } from "../../src/app/planStore";
import { createRunLogStore } from "../../src/app/runLogStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";
import { singlesOnly } from "../support/singlesOnly";

const now = new Date("2026-12-17T10:00:00Z");
const ENVIRONMENT = "https://contoso-dev.crm4.dynamics.com";

/** A plan of two contacts, taken to the status inactive when `inactive` is set. */
async function setup(inactive = false) {
    const client = createFakeDataverseClient();
    const writer = createFakeDataverseWriter();
    const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
    await plan.getState().addTable("contact");
    plan.getState().setCount("n1", 2);
    if (inactive) plan.getState().setStatus("n1", { state: 1, reason: 2 });
    const run = createRunStore(singlesOnly(writer), plan, () => now, client);
    return { writer, plan, run, client };
}

describe("continuing a run in the store", () => {
    it("keeps a record whose status steps failed through a continuation that was aborted, so the next one does not create it again", async () => {
        const { writer, run } = await setup(true);
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.", "update");
        await run.getState().start({ environmentUrl: ENVIRONMENT });
        expect(run.getState()).toMatchObject({ created: 1, resumable: true });

        // The continuation is aborted before it sends anything: it never reports the record again.
        const aborted = run.getState().resume(ENVIRONMENT);
        run.getState().abort();
        await aborted;
        expect(run.getState()).toMatchObject({ status: "finished", resumable: true });

        await run.getState().resume(ENVIRONMENT);
        expect(writer.records.size).toBe(2);
        expect([...writer.records.values()].map((r) => r.values.statecode)).toEqual([1, 1]);
        expect(run.getState()).toMatchObject({ created: 2, failures: [], resumable: false });
    });

    it("still lists a created record whose status steps failed after a continuation that was aborted, so cleanup deletes it", async () => {
        const { writer, run } = await setup(true);
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.", "update");
        await run.getState().start({ environmentUrl: ENVIRONMENT });
        const aborted = run.getState().resume(ENVIRONMENT);
        run.getState().abort();
        await aborted;
        // A failure that holds the id of a record that exists: the list for cleanup and the log read it.
        expect(run.getState().failures).toHaveLength(1);
        expect(run.getState().failures[0]).toMatchObject({ outcome: "failed", id: expect.any(String) as string });
        await createCleanupStore(writer, run, () => now)
            .getState()
            .deleteLastRun();
        expect(writer.records.size).toBe(0);
    });

    it("adds up what was created, keeps the run id, and leaves nothing to continue", async () => {
        const { writer, run } = await setup();
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        await run.getState().start({ environmentUrl: ENVIRONMENT });
        const runId = run.getState().runId;
        await run.getState().resume(ENVIRONMENT);
        expect(run.getState()).toMatchObject({ runId, created: 2, total: 2, failures: [], error: null, resumable: false, result: { created: 2, failed: 0 } });
        const requests = writer.requests.length;
        // A complete run is not continued, and nothing is sent.
        await run.getState().resume(ENVIRONMENT);
        expect(writer.requests).toHaveLength(requests);
    });

    it("continues only in the environment the run started in", async () => {
        const { writer, run } = await setup();
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        await run.getState().start({ environmentUrl: ENVIRONMENT });
        const requests = writer.requests.length;
        await run.getState().resume("https://other.crm4.dynamics.com");
        await run.getState().resume(undefined);
        expect(writer.requests).toHaveLength(requests);
        expect(run.getState().resumable).toBe(true);
        await run.getState().resume(ENVIRONMENT);
        expect(run.getState().created).toBe(2);
    });

    it("cannot be continued once records of the run were deleted from the tool", async () => {
        const { writer, run } = await setup();
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        await run.getState().start({ environmentUrl: ENVIRONMENT });
        await createCleanupStore(writer, run, () => now)
            .getState()
            .deleteLastRun();
        expect(run.getState().resumable).toBe(false);
    });

    it("leaves one entry in the run log, with everything the run created", async () => {
        const { writer, run, client } = await setup();
        const log = createRunLogStore({ preferences: memoryPreferences().preferences, client, run });
        await log.getState().load();
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        await run.getState().start({ environmentUrl: ENVIRONMENT });
        await expect.poll(() => log.getState().entries[0]?.created).toBe(1);
        await run.getState().resume(ENVIRONMENT);
        await expect.poll(() => log.getState().entries[0]?.created).toBe(2);
        expect(log.getState().entries).toHaveLength(1);
        expect(log.getState().entries[0]).toMatchObject({ outcome: "done", failed: 0 });
    });
});
