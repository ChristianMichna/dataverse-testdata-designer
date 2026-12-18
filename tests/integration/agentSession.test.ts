/**
 * An AI opens the tool window with a plan: the plan lands on the canvas, the user confirms the run
 * as always, and the result goes back to the AI. Runs against the demo environment and the fake writer.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createAgentSession } from "../../src/app/agentSession";
import { createCleanupStore } from "../../src/app/cleanupStore";
import { createPlanStore } from "../../src/app/planStore";
import { createRunLogStore } from "../../src/app/runLogStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import type { DataverseClient, DataverseWriter, InvocationHost, Preferences } from "../../src/core/ports";
import { singlesOnly } from "../support/singlesOnly";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";

const now = new Date("2026-12-16T09:00:00Z");

const plan = {
    name: "Anfragen",
    nodes: [
        { table: "contact", count: 2 },
        { table: "new_anfrage", count: 2, fields: { new_name: { pattern: "Anfrage {n}" } } },
    ],
    edges: [{ from: "n2", to: "n1", column: "new_kundeid" }],
};

/** `runsOn` is what the run talks to when that is not the fake itself. */
function setup(
    launch: Record<string, unknown> | null,
    writer = createFakeDataverseWriter(),
    returnFails = false,
    saving: Preferences | null = null,
    runsOn?: DataverseWriter,
    clientOverride?: DataverseClient,
) {
    const client = clientOverride ?? createFakeDataverseClient();
    const planStore = createPlanStore(createTableDetails(client), memoryFiles().files, { collection: "New", scenario: "Scenario" });
    const runStore = createRunStore(runsOn ?? writer, planStore, () => now);
    const answers: Array<Record<string, unknown>> = [];
    const host: InvocationHost = {
        getLaunch: () => Promise.resolve(launch),
        returnData: (answer) => {
            if (returnFails) return Promise.reject(new Error("The host closed the launch."));
            answers.push(answer);
            return Promise.resolve();
        },
    };
    const { preferences, saved: values } = memoryPreferences();
    const log = createRunLogStore({ preferences: saving ?? preferences, client, run: runStore });
    const session = createAgentSession({
        host,
        plan: planStore,
        run: runStore,
        cleanup: createCleanupStore(writer, runStore),
        log,
        logWaitMs: 50,
        client,
        now: () => now,
    });
    /** The answer goes back once the run is in the log, so it arrives a moment after the run ends. */
    const answered = () => expect.poll(() => answers.length).toBeGreaterThan(0);
    return { session, planStore, runStore, writer, answers, log, values, answered };
}

describe("an AI launches the tool", () => {
    it("does nothing when the user opened the tool", async () => {
        const { session, planStore, answers } = setup(null);
        await session.getState().open();
        expect(session.getState().status).toBe("none");
        expect(planStore.getState().scenario.nodes).toEqual([]);
        expect(answers).toEqual([]);
    });

    it("puts the AI's plan on the canvas and waits for the user", async () => {
        const { session, planStore, answers } = setup({ action: "run", plan, __pptb: { source: "mcp" } });
        await session.getState().open();
        expect(session.getState().status).toBe("proposed");
        const state = planStore.getState();
        expect(state.name).toBe("Anfragen");
        expect(state.scenario.nodes.map((n) => n.table)).toEqual(["contact", "new_anfrage"]);
        expect(Object.keys(state.tables).sort()).toEqual(["contact", "new_anfrage"]);
        expect(answers).toEqual([]);
    });

    it("hands the result of the run back: counts, ids per card, and the cleanup queries of the run", async () => {
        const { session, runStore, writer, answers, answered } = setup({ action: "run", plan });
        await session.getState().open();
        await runStore.getState().start();
        await answered();
        expect(answers).toHaveLength(1);
        const [answer] = answers as [{ status: string; result: Record<string, unknown> }];
        const runId = runStore.getState().runId ?? "";
        expect(answer).toMatchObject({ status: "success", result: { runId, created: 6, failed: 0, skipped: 0, aborted: false } });
        const cards = answer.result.cards as Array<{ node: string; table: string; created: number; ids: string[] }>;
        expect(cards.map((c) => [c.node, c.table, c.created, c.ids.length])).toEqual([
            ["n1", "contact", 2, 2],
            ["n2", "new_anfrage", 4, 4],
        ]);
        expect(new Set(cards.flatMap((c) => c.ids))).toEqual(new Set(writer.records.keys()));
        const cleanup = answer.result.cleanup as Array<{ table: string; fetchXml: string }>;
        expect(cleanup.map((q) => q.table)).toEqual(["new_anfrage", "contact"]);
        expect(cleanup[0]?.fetchXml).toContain(`TDG-${runId}-%`);
    });

    it("reports failed records with the reason, so the AI can tell the user", async () => {
        const writer = createFakeDataverseWriter();
        const failing: DataverseWriter = {
            ...singlesOnly(writer),
            create: (table: string, record: Record<string, unknown>) =>
                table === "new_anfrage" ? Promise.reject(new Error("Business rule failed")) : writer.create(table, record),
        };
        const { session, runStore, answers, answered } = setup({ action: "run", plan }, writer, false, null, failing);
        await session.getState().open();
        await runStore.getState().start();
        await answered();
        const result = (answers[0] as { result: { created: number; failed: number; failures: Array<{ node: string; message: string }> } }).result;
        expect([result.created, result.failed]).toEqual([2, 4]);
        expect(result.failures.map((f) => [f.node, f.message])).toEqual(Array(4).fill(["n2", "Business rule failed"]));
    });

    it("counts the links of a run, and says which link was refused", async () => {
        const linkedPlan = {
            nodes: [
                { table: "contact", count: 1 },
                { table: "new_anfrage", count: 1 },
                { table: "product", count: 2 },
            ],
            edges: [{ from: "n2", column: "new_kundeid", to: "n1" }],
            associations: [{ from: "n2", to: "n3", relationship: "new_anfrage_product" }],
        };
        const writer = createFakeDataverseWriter();
        const refusing = { ...writer, associate: () => Promise.reject(new Error("Refused")) };
        const { session, runStore, answers, answered } = setup({ action: "run", plan: linkedPlan }, refusing);
        await session.getState().open();
        await runStore.getState().start();
        await answered();
        const result = (
            answers[0] as {
                result: {
                    associated: number;
                    failed: number;
                    failures: Array<{ link?: { relationship: string; otherNode: string; otherNumber: number }; message: string }>;
                };
            }
        ).result;
        expect([result.associated, result.failed]).toEqual([0, 2]);
        expect(result.failures.map((f) => [f.link?.relationship, f.link?.otherNode, f.link?.otherNumber, f.message])).toEqual([
            ["new_anfrage_product", "n3", 1, "Refused"],
            ["new_anfrage_product", "n3", 2, "Refused"],
        ]);
    });

    it("answers cancelled when the user discards the plan, and writes nothing", async () => {
        const { session, writer, answers } = setup({ action: "run", plan });
        await session.getState().open();
        await session.getState().decline();
        expect(answers).toEqual([{ status: "cancelled" }]);
        expect(session.getState().status).toBe("answered");
        expect(writer.records.size).toBe(0);
    });

    it("answers once when the user discards twice in a row", async () => {
        const { session, answers } = setup({ action: "run", plan });
        await session.getState().open();
        await Promise.all([session.getState().decline(), session.getState().decline()]);
        expect(answers).toEqual([{ status: "cancelled" }]);
    });

    it("answers an error with the path of the problem for a plan that cannot be read, and keeps the canvas empty", async () => {
        const { session, planStore, answers } = setup({ action: "run", plan: { nodes: [{ count: 2 }] } });
        await session.getState().open();
        expect(session.getState().status).toBe("invalid");
        expect(answers).toEqual([{ status: "error", error: expect.stringContaining("plan.nodes[0].table") as string }]);
        expect(planStore.getState().scenario.nodes).toEqual([]);
    });

    it("saves the run in the run log before the AI is answered, because the answer closes the window", async () => {
        const { session, runStore, values, answers, log } = setup({ action: "run", plan });
        const answeredWith: unknown[] = [];
        runStore.subscribe((state) => {
            if (state.status === "finished") answeredWith.push(values.get("runLog"));
        });
        await session.getState().open();
        await runStore.getState().start();
        await expect.poll(() => answers.length).toBe(1);
        expect(log.getState().entries).toHaveLength(1);
        expect(values.get("runLog")).toEqual([expect.objectContaining({ runId: runStore.getState().runId, created: 6 })]);
        // Nothing was saved yet when the run finished: the answer really waited for the save.
        expect(answeredWith).toEqual([undefined]);
    });

    it("answers the AI even when the run log cannot be saved in time", async () => {
        const stuck: Preferences = { get: () => Promise.resolve(undefined), set: () => new Promise(() => undefined) };
        const { session, runStore, answers } = setup({ action: "run", plan }, createFakeDataverseWriter(), false, stuck);
        await session.getState().open();
        await runStore.getState().start();
        await expect.poll(() => answers.length).toBe(1);
        expect(answers[0]).toMatchObject({ status: "success" });
    });

    it("answers describe and check in the window as well, in case the agent asked for a windowed run", async () => {
        const { session, answers } = setup({ action: "describe", search: "kontakt" });
        await session.getState().open();
        expect(answers).toEqual([{ status: "success", result: expect.objectContaining({ tables: expect.any(Array) as unknown[] }) as object }]);
        expect(session.getState().status).toBe("answered");
    });

    it("cannot be discarded once the user started the run: the AI still gets the result", async () => {
        const writer = createFakeDataverseWriter();
        const release = writer.hold();
        const { session, runStore, answers, answered } = setup({ action: "run", plan }, writer);
        await session.getState().open();
        const running = runStore.getState().start();
        await session.getState().decline();
        expect(session.getState().status).toBe("running");
        release();
        await running;
        await answered();
        expect(answers).toHaveLength(1);
        expect(answers[0]).toMatchObject({ status: "success", result: { created: 6 } });
    });

    it("tells what exists when the run breaks off with an error, so the AI can point to the cleanup", async () => {
        const { session, planStore, runStore, answers, answered } = setup({ action: "run", plan });
        await session.getState().open();
        const { scenario, tables } = planStore.getState();
        // The executor itself fails after one record was created (not a record failing, which the run reports).
        // The fake writer cannot make the executor throw, so the run store is put into that state directly.
        runStore.setState({
            status: "running",
            runId: "ABCDE",
            ran: { scenario, tables },
            records: [{ nodeId: "n1", number: 1, name: null, outcome: "created", id: "id-1" }],
        });
        runStore.setState({ status: "finished", error: "Out of memory", result: null });
        await answered();
        expect(answers).toEqual([
            {
                status: "error",
                error: "The run stopped on an error: Out of memory",
                result: expect.objectContaining({
                    runId: "ABCDE",
                    created: 1,
                    cards: [expect.objectContaining({ node: "n1", ids: ["id-1"] }), expect.objectContaining({ node: "n2", ids: [] })],
                    cleanup: [expect.objectContaining({ table: "new_anfrage" }), expect.objectContaining({ table: "contact" })],
                }) as object,
            },
        ]);
    });

    it("does not claim the AI was answered when handing over the answer failed", async () => {
        const { session } = setup({ action: "run", plan: { nodes: [{ count: 2 }] } }, createFakeDataverseWriter(), true);
        await session.getState().open();
        expect(session.getState()).toMatchObject({ status: "failed", error: "The host closed the launch." });
    });

    it("shows a launch that cannot be read instead of failing silently", async () => {
        const client = createFakeDataverseClient();
        const planStore = createPlanStore(createTableDetails(client), memoryFiles().files, { collection: "New", scenario: "Scenario" });
        const run = createRunStore(createFakeDataverseWriter(), planStore, () => now);
        const session = createAgentSession({
            host: { getLaunch: () => Promise.reject(new Error("No launch context.")), returnData: () => Promise.resolve() },
            plan: planStore,
            run,
            cleanup: createCleanupStore(createFakeDataverseWriter(), run),
            log: createRunLogStore({ preferences: memoryPreferences().preferences, client, run }),
            client,
            now: () => now,
        });
        await session.getState().open();
        expect(session.getState()).toMatchObject({ status: "failed", error: "No launch context." });
    });
});

describe("an AI asks for a cleanup", () => {
    const cleanup = { action: "cleanup", plan, runId: "AB234" };

    it("names the run, its tables and the environment, and creates nothing before the user agrees", async () => {
        const { session, writer, answers } = setup(cleanup);
        await session.getState().open();
        expect(session.getState()).toMatchObject({
            status: "cleanup",
            cleanupAsk: {
                runId: "AB234",
                tables: ["new_anfrage", "contact"],
                environment: { name: "Contoso DEV (Demo)", url: "https://contoso-dev.crm4.dynamics.com" },
            },
        });
        expect(writer.bulkDeleteJobs).toEqual([]);
        expect(answers).toEqual([]);
    });

    it("creates one job for the run, however often the user clicks", async () => {
        const { session, writer, answers } = setup(cleanup);
        await session.getState().open();
        await Promise.all([session.getState().confirmCleanup(), session.getState().confirmCleanup()]);
        expect(writer.bulkDeleteJobs).toHaveLength(1);
        expect(answers).toEqual([{ status: "success", result: { runId: "AB234", jobName: "Testdata cleanup AB234", tables: ["new_anfrage", "contact"] } }]);
    });

    it("deletes what the AI asked for, even when the plan on the canvas is changed before the user agrees", async () => {
        const { session, planStore, writer } = setup(cleanup);
        await session.getState().open();
        planStore.getState().remove("n2");
        await session.getState().confirmCleanup();
        expect(writer.bulkDeleteJobs[0]?.queries.map((q) => q.table)).toEqual(["new_anfrage", "contact"]);
    });

    it("tells the AI when Dataverse refuses the job", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("bulkdelete", "Privilege missing", "execute");
        const { session, answers } = setup(cleanup, writer);
        await session.getState().open();
        await session.getState().confirmCleanup();
        expect(answers).toEqual([{ status: "error", error: expect.stringContaining("Privilege missing") as string }]);
    });

    it("creates no job when the connection changed while the user decided", async () => {
        const client = createFakeDataverseClient();
        let url = "https://contoso-dev.crm4.dynamics.com";
        const switching: DataverseClient = { ...client, getEnvironment: () => Promise.resolve({ name: "Somewhere", url }) };
        const { session, writer, answers } = setup(cleanup, createFakeDataverseWriter(), false, null, undefined, switching);
        await session.getState().open();
        url = "https://contoso-prod.crm4.dynamics.com";
        await session.getState().confirmCleanup();
        expect(writer.bulkDeleteJobs).toEqual([]);
        expect(answers).toEqual([{ status: "error", error: expect.stringContaining("connection changed") as string }]);
    });

    it("answers the AI when the connection cannot be read on confirm", async () => {
        const client = createFakeDataverseClient();
        let broken = false;
        const flaky: DataverseClient = { ...client, getEnvironment: () => (broken ? Promise.reject(new Error("host gone")) : client.getEnvironment()) };
        const { session, writer, answers } = setup(cleanup, createFakeDataverseWriter(), false, null, undefined, flaky);
        await session.getState().open();
        broken = true;
        await session.getState().confirmCleanup();
        expect(writer.bulkDeleteJobs).toEqual([]);
        expect(answers).toEqual([{ status: "error", error: expect.stringContaining("connection changed") as string }]);
    });

    it("refuses a plan whose tables cannot carry the run prefix, and a launch without a connection", async () => {
        const noPrefix = setup({ action: "cleanup", plan: { nodes: [{ table: "systemuser" }] }, runId: "AB234" });
        await noPrefix.session.getState().open();
        expect(noPrefix.session.getState().status).toBe("invalid");
        expect(noPrefix.answers).toEqual([{ status: "error", error: expect.stringContaining("run prefix") as string }]);

        const client = createFakeDataverseClient();
        const noConnection = setup(cleanup, createFakeDataverseWriter(), false, null, undefined, { ...client, getEnvironment: () => Promise.resolve(null) });
        await noConnection.session.getState().open();
        expect(noConnection.answers).toEqual([{ status: "error", error: expect.stringContaining("No connection") as string }]);
    });

    it.each([
        ["a run id in lower case", { ...cleanup, runId: "ab234" }, "runId"],
        ["a run id of the wrong length", { ...cleanup, runId: "AB2345" }, "runId"],
        ["no plan", { action: "cleanup", runId: "AB234" }, "plan"],
    ])("refuses %s", async (_what, launch, expected) => {
        const { session, writer, answers } = setup(launch);
        await session.getState().open();
        expect(answers).toEqual([{ status: "error", error: expect.stringContaining(expected) as string }]);
        expect(writer.bulkDeleteJobs).toEqual([]);
    });
});
