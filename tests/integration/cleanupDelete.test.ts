/**
 * Cleaning up from the tool, after the user confirmed: deleting the records of the last run (children first, what
 * Dataverse refuses is reported) and creating one bulk-delete job for the run prefix.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createCleanupStore } from "../../src/app/cleanupStore";
import { createPlanStore } from "../../src/app/planStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

const now = new Date("2026-12-17T10:00:00Z");

/** Two contacts, each with two requests, created by one run. */
async function ranPlan() {
    const client = createFakeDataverseClient();
    const writer = createFakeDataverseWriter();
    const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
    await plan.getState().addTable("contact");
    plan.getState().setCount("n1", 2);
    await plan.getState().addTable("new_anfrage");
    plan.getState().setCount("n2", 2);
    plan.getState().connect("n2", "new_kundeid", "n1");
    const run = createRunStore(writer, plan, () => now, client);
    await run.getState().start();
    const cleanup = createCleanupStore(writer, run, () => now);
    return { writer, plan, run, cleanup };
}

describe("delete the records of the last run", () => {
    it("deletes children before parents, so no lookup blocks a delete", async () => {
        const { writer, cleanup } = await ranPlan();
        expect(writer.records.size).toBe(6);
        await cleanup.getState().deleteLastRun();
        expect(cleanup.getState().deleting).toMatchObject({ status: "finished", total: 6, deleted: 6, failed: 0 });
        expect(writer.records.size).toBe(0);
        expect(writer.requests.filter((r) => r.method === "delete").map((r) => r.table)).toEqual([
            "new_anfrage",
            "new_anfrage",
            "new_anfrage",
            "new_anfrage",
            "contact",
            "contact",
        ]);
    });

    it("reports a record Dataverse refuses to delete and goes on with the others", async () => {
        const { writer, cleanup } = await ranPlan();
        writer.failNext("new_anfrage", "Locked by a plug-in", "delete");
        await cleanup.getState().deleteLastRun();
        const { deleting } = cleanup.getState();
        // One request is refused; its parent cannot go either, because the record still points to it.
        expect(deleting.result?.failed.map((f) => f.table)).toEqual(["new_anfrage", "contact"]);
        expect(deleting.result?.failed[0]?.message).toBe("Locked by a plug-in");
        expect(deleting.deleted).toBe(4);
        expect(writer.records.size).toBe(2);
    });

    it("does nothing without a run", async () => {
        const client = createFakeDataverseClient();
        const writer = createFakeDataverseWriter();
        const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
        const cleanup = createCleanupStore(writer, createRunStore(writer, plan), () => now);
        await cleanup.getState().deleteLastRun();
        expect(cleanup.getState().deleting.status).toBe("idle");
        expect(writer.requests).toEqual([]);
    });
});

describe("the bulk-delete job", () => {
    it("is one job with a query per table in delete order, for the run prefix", async () => {
        const { writer, run, cleanup } = await ranPlan();
        const { ran, runId } = run.getState();
        await cleanup.getState().createBulkDeleteJob(ran?.scenario ?? { id: "", name: "", nodes: [], edges: [] }, ran?.tables ?? {}, runId);
        expect(cleanup.getState().job).toMatchObject({ status: "created", name: `Testdata cleanup ${runId ?? ""}` });
        expect(writer.bulkDeleteJobs).toEqual([
            {
                name: `Testdata cleanup ${runId ?? ""}`,
                startAt: "2026-12-17T10:00:00.000Z",
                queries: [
                    { table: "new_anfrage", column: "new_name", beginsWith: `TDG-${runId ?? ""}-` },
                    { table: "contact", column: "lastname", beginsWith: `TDG-${runId ?? ""}-` },
                ],
            },
        ]);
    });

    it("says why the job could not be created", async () => {
        const { writer, run, cleanup } = await ranPlan();
        writer.failNext("bulkdelete", "No privilege to create bulk delete jobs", "execute");
        const { ran } = run.getState();
        if (!ran) throw new Error("no run");
        await cleanup.getState().createBulkDeleteJob(ran.scenario, ran.tables, null);
        expect(cleanup.getState().job).toMatchObject({ status: "failed", error: "No privilege to create bulk delete jobs" });
    });
});
