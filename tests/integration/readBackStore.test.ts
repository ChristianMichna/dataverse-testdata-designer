/** The run store reading back after a run: what makes an answer stale, and when there is nothing left to read. */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createPlanStore } from "../../src/app/planStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, connect, emptyScenario, setCount, type Scenario } from "../../src/core/plan";
import type { DataverseClient } from "../../src/core/ports";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";
import { singlesOnly } from "../support/singlesOnly";

const now = new Date("2026-12-18T10:00:00Z");
const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

function scenario(): Scenario {
    let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 1);
    s = setCount(addNode(s, "new_anfrage", { x: 400, y: 0 }).scenario, "n2", 2);
    const linked = connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []);
    if (!linked.ok) throw new Error(linked.error);
    return linked.scenario;
}

async function setup(wrap: (client: DataverseClient) => DataverseClient = (c) => c) {
    const writer = createFakeDataverseWriter();
    const client = wrap(createFakeDataverseClient(undefined, writer));
    const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
    await plan.getState().loadPlan("Anfragen", scenario());
    const run = createRunStore(singlesOnly(writer), plan, () => now, client);
    await run.getState().start({ environmentUrl: "https://contoso-dev.crm4.dynamics.com" });
    return { writer, plan, run };
}

describe("reading back in the run store", () => {
    it("reads nothing while no run has finished", async () => {
        const writer = createFakeDataverseWriter();
        const client = createFakeDataverseClient(undefined, writer);
        const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
        const run = createRunStore(singlesOnly(writer), plan, () => now, client);
        await run.getState().readComputed(false);
        expect(run.getState().readBack).toEqual({ status: "idle" });
    });

    it("holds the values after a finished run", async () => {
        const { run } = await setup();
        await run.getState().readComputed(false);
        expect(run.getState().readBack).toMatchObject({ status: "done", result: { cards: [{ table: "new_anfrage", created: 2 }] } });
    });

    it("drops an answer that arrives after a new run has started", async () => {
        let release = () => {};
        let hold = false;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const { run } = await setup((client) => ({
            ...client,
            getJson: async (url: string) => {
                if (hold && url.includes("?$select=")) await gate;
                return client.getJson(url);
            },
        }));
        hold = true;
        const slow = run.getState().readComputed(false);
        expect(run.getState().readBack.status).toBe("reading");
        hold = false;
        await run.getState().start({ environmentUrl: "https://contoso-dev.crm4.dynamics.com" });
        release();
        await slow;
        expect(run.getState().readBack).toEqual({ status: "idle" });
    });

    it("offers nothing once the records of the run are being deleted, and forgets what was read", async () => {
        const { run } = await setup();
        await run.getState().readComputed(true);
        run.getState().recordsDeleted();
        expect(run.getState()).toMatchObject({ recordsGone: true, readBack: { status: "idle" } });
        await run.getState().readComputed(false);
        expect(run.getState().readBack).toEqual({ status: "idle" });
    });
});
