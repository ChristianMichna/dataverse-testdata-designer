/**
 * The run log ("Letzte Läufe"): every run of the tool, started by the user or confirmed for an AI,
 * leaves an entry in the tool preferences that says which records it created in which environment.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { createPlanStore } from "../../src/app/planStore";
import { createRunLogStore } from "../../src/app/runLogStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { parseRunLog, recordLink, RUN_LOG_LIMIT } from "../../src/core/run";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";

const now = new Date("2026-12-16T09:00:00Z");

async function setup(initial: Record<string, unknown> = {}) {
    const client = createFakeDataverseClient();
    const writer = createFakeDataverseWriter();
    const { preferences, saved: values } = memoryPreferences(initial);
    const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
    const run = createRunStore(writer, plan, () => now);
    const log = createRunLogStore({ preferences, client, run });
    await log.getState().load();
    /** Runs the plan and waits until the run is in the log. */
    const runPlan = async () => {
        const before = log.getState().entries.length;
        await run.getState().start();
        await expect.poll(() => log.getState().entries[0]?.runId).toBe(run.getState().runId);
        return { added: log.getState().entries.length - before };
    };
    return { client, writer, preferences, values, plan, run, log, runPlan };
}

describe("run log", () => {
    it("is empty before the first run", async () => {
        const { log } = await setup();
        expect(log.getState()).toMatchObject({ entries: [], saveError: null });
    });

    it("records a run: when, where and the records of each card with their names and links", async () => {
        const { plan, writer, log, runPlan } = await setup();
        await plan.getState().addTable("contact");
        plan.getState().setCount("n1", 2);
        await plan.getState().addTable("new_anfrage");
        plan.getState().setCount("n2", 1);
        plan.getState().connect("n2", "new_kundeid", "n1");
        await runPlan();

        const [entry] = log.getState().entries;
        expect(entry).toMatchObject({
            at: now.toISOString(),
            environment: { name: "Contoso DEV (Demo)", url: "https://contoso-dev.crm4.dynamics.com" },
            outcome: "done",
            created: 4,
            failed: 0,
            skipped: 0,
        });
        expect(entry?.cards.map((c) => [c.nodeId, c.table, c.created.length])).toEqual([
            ["n1", "contact", 2],
            ["n2", "new_anfrage", 2],
        ]);
        const contact = entry?.cards[0]?.created[0];
        expect(writer.records.get(contact?.id ?? "")?.table).toBe("contact");
        expect(contact?.name).toBe(writer.records.get(contact?.id ?? "")?.values.lastname);
        expect(contact?.name).toMatch(new RegExp(`^TDG-${entry?.runId ?? "?"}-`));
    });

    it("notes the status the records ended in, with the wording of the environment", async () => {
        const { plan, log, runPlan } = await setup();
        await plan.getState().addTable("salesorder");
        plan.getState().setStatus("n1", { state: 3, reason: 100001 });
        await runPlan();
        expect(log.getState().entries[0]?.cards[0]?.status).toBe("Erfüllt: Vollständig");
    });

    it("keeps failed records with their error and counts skipped ones", async () => {
        const { plan, writer, log, runPlan } = await setup();
        await plan.getState().addTable("contact");
        await plan.getState().addTable("new_anfrage");
        plan.getState().connect("n2", "new_kundeid", "n1");
        writer.failNext("contact", "Plug-in said no.");
        await runPlan();
        const entry = log.getState().entries[0];
        expect(entry).toMatchObject({ outcome: "done", created: 0, failed: 1, skipped: 1 });
        expect(entry?.cards[0]?.failed).toEqual([{ number: 1, message: "Plug-in said no.", id: null }]);
        expect(entry?.cards[1]?.skipped).toBe(1);
    });

    it("marks an aborted run", async () => {
        const { plan, run, writer, log } = await setup();
        await plan.getState().addTable("contact");
        plan.getState().setCount("n1", 5);
        const release = writer.hold();
        const running = run.getState().start();
        run.getState().abort();
        release();
        await running;
        await expect.poll(() => log.getState().entries[0]?.outcome).toBe("aborted");
    });

    it("lists the newest run first, keeps the last runs only and survives a restart", async () => {
        const first = await setup();
        await first.plan.getState().addTable("contact");
        for (let i = 0; i < RUN_LOG_LIMIT + 2; i++) await first.runPlan();
        const ids = first.log.getState().entries.map((e) => e.runId);
        expect(ids).toHaveLength(RUN_LOG_LIMIT);
        expect(new Set(ids).size).toBe(RUN_LOG_LIMIT);
        expect(ids[0]).toBe(first.run.getState().runId);

        const restarted = await setup(Object.fromEntries(first.values));
        expect(restarted.log.getState().entries.map((e) => e.runId)).toEqual(ids);
    });

    it("limits the records it stores per card but still counts all of them", async () => {
        const { plan, log, runPlan } = await setup();
        await plan.getState().addTable("contact");
        plan.getState().setCount("n1", 120);
        await runPlan();
        const card = log.getState().entries[0]?.cards[0];
        expect(card?.created).toHaveLength(100);
        expect(card?.createdCount).toBe(120);
    });

    it("ignores a saved log it cannot read and does not stop the next run from being logged", async () => {
        const { plan, log, runPlan } = await setup({ runLog: [{ runId: 42 }, "x", null] });
        expect(log.getState().entries).toEqual([]);
        await plan.getState().addTable("contact");
        expect((await runPlan()).added).toBe(1);
    });

    it("still logs the run when the settings cannot be saved", async () => {
        const { plan, run, log } = await setup();
        const failing = createRunLogStore({
            preferences: { get: () => Promise.resolve(undefined), set: () => Promise.reject(new Error("disk full")) },
            client: createFakeDataverseClient(),
            run,
        });
        await plan.getState().addTable("contact");
        await run.getState().start();
        await expect.poll(() => failing.getState().entries).toHaveLength(1);
        expect(failing.getState().saveError).toBe("disk full");
        expect(log.getState().entries).toHaveLength(1);
    });

    it("keeps the saved runs when they could not be read, and finds them again for the next save", async () => {
        const first = await setup();
        await first.plan.getState().addTable("contact");
        await first.runPlan();
        const saved = first.values.get("runLog");

        const client = createFakeDataverseClient();
        const writes: unknown[] = [];
        let readable = false;
        const preferences = {
            get: () => (readable ? Promise.resolve(saved) : Promise.reject(new Error("Settings are locked."))),
            set: (_key: string, value: unknown) => {
                writes.push(value);
                return Promise.resolve();
            },
        };
        const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
        const run = createRunStore(createFakeDataverseWriter(), plan, () => now);
        const log = createRunLogStore({ preferences, client, run });
        await plan.getState().addTable("contact");

        await run.getState().start();
        await log.getState().flush();
        expect(writes).toEqual([]);
        expect(log.getState()).toMatchObject({ loadError: "Settings are locked.", saveError: null });
        expect(log.getState().entries).toHaveLength(1);

        readable = true;
        await run.getState().start();
        await log.getState().flush();
        expect(writes).toHaveLength(1);
        expect((writes[0] as Array<{ runId: string }>).map((e) => e.runId)).toEqual([
            run.getState().runId,
            ...log
                .getState()
                .entries.slice(1)
                .map((e) => e.runId),
        ]);
        expect(log.getState().entries).toHaveLength(3);
        expect(log.getState()).toMatchObject({ loadError: null, saveError: null });
    });

    it("names the environment the run started in, even when the connection changes during the run", async () => {
        const client = createFakeDataverseClient();
        let current = { name: "Contoso DEV (Demo)", url: "https://contoso-dev.crm4.dynamics.com" };
        client.getEnvironment = () => Promise.resolve(current);
        const writer = createFakeDataverseWriter();
        const { preferences } = memoryPreferences();
        const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
        const run = createRunStore(writer, plan, () => now);
        const log = createRunLogStore({ preferences, client, run });
        await plan.getState().addTable("contact");
        const release = writer.hold();
        const running = run.getState().start();
        await Promise.resolve();
        current = { name: "Fabrikam PROD", url: "https://fabrikam.crm4.dynamics.com" };
        release();
        await running;
        await log.getState().flush();
        expect(log.getState().entries[0]?.environment?.name).toBe("Contoso DEV (Demo)");
    });

    it("reads back only what it can trust: complete entries once each, links only to web addresses", async () => {
        const { plan, runPlan, log } = await setup();
        await plan.getState().addTable("contact");
        await runPlan();
        const [good] = log.getState().entries;
        if (!good) throw new Error("missing entry");
        const stored = [
            good,
            good,
            { ...good, runId: "OTHER", environment: { name: "Evil", url: "javascript:alert(1)" } },
            { ...good, runId: "BROKEN", cards: [{ nodeId: "n1" }] },
            { ...good, runId: "BADTIME", at: "yesterday" },
        ];
        expect(parseRunLog(stored).map((e) => e.runId)).toEqual([good.runId]);
        expect(parseRunLog("nope")).toEqual([]);
        const huge = {
            ...good,
            cards: [{ ...(good.cards[0] as object), created: Array.from({ length: 150 }, (_, i) => ({ number: i + 1, id: `id-${String(i)}`, name: null })) }],
        };
        expect(parseRunLog([huge])[0]?.cards[0]?.created).toHaveLength(100);
    });

    it("logs a run that broke off with an error as interrupted, with what it had created", async () => {
        const { plan, run, log } = await setup();
        await plan.getState().addTable("contact");
        const { scenario, tables } = plan.getState();
        // The executor itself fails after one record was created (not a record failing, which the run reports);
        // the fake writer cannot make it throw, so the run store is put into that state directly.
        run.setState({
            status: "running",
            runId: "ABCDE",
            startedAt: now,
            ran: { scenario, tables },
            records: [{ nodeId: "n1", number: 1, name: "TDG-ABCDE-Test", outcome: "created", id: "id-1" }],
        });
        run.setState({ status: "finished", error: "Out of memory", result: null });
        await log.getState().flush();
        expect(log.getState().entries[0]).toMatchObject({ runId: "ABCDE", outcome: "error", error: "Out of memory", created: 1 });
    });

    it("links a record to its form in the environment", () => {
        expect(recordLink("https://contoso-dev.crm4.dynamics.com/", "contact", "0000-1")).toBe(
            "https://contoso-dev.crm4.dynamics.com/main.aspx?pagetype=entityrecord&etn=contact&id=0000-1",
        );
    });
});
