/**
 * The warning before a run: which plug-in steps, workflows and cloud flows react to the tables of the plan,
 * and the header that skips custom plug-ins. Read from the demo environment through the same client as the designer.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, emptyScenario } from "../../src/core/plan";
import { BYPASS_PLUGINS_HEADERS, executeRun, findAutomation } from "../../src/core/run";
import type { DataverseClient } from "../../src/core/ports";
import { createPlanStore } from "../../src/app/planStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

const client = createFakeDataverseClient();

describe("automation on the tables of a plan", () => {
    it("lists custom plug-in steps on create or update, published workflows and cloud flows, per table", async () => {
        const report = await findAutomation(client, ["new_anfrage", "contact", "account", "product"]);
        expect(report.incomplete).toBe(false);
        expect(report.tables).toEqual([
            { table: "new_anfrage", plugins: ["Anfrage: Nummer vergeben"], workflows: ["Anfrage bestätigen"], flows: [] },
            { table: "contact", plugins: ["Kontakt: Dubletten prüfen"], workflows: [], flows: ["Neuer Kontakt: Teams-Nachricht"] },
        ]);
    });

    it("says nothing for tables without automation", async () => {
        expect(await findAutomation(client, ["account", "product"])).toEqual({ tables: [], incomplete: false });
    });

    it("says the list may be incomplete when the environment refuses a query", async () => {
        const refusing: DataverseClient = {
            getEnvironment: () => client.getEnvironment(),
            getJson: (url) =>
                url.startsWith("sdkmessageprocessingsteps")
                    ? Promise.reject(new Error("Principal user is missing privilege prvReadSdkMessageProcessingStep"))
                    : client.getJson(url),
        };
        const report = await findAutomation(refusing, ["new_anfrage"]);
        expect(report.incomplete).toBe(true);
        expect(report.tables).toEqual([{ table: "new_anfrage", plugins: [], workflows: ["Anfrage bestätigen"], flows: [] }]);
    });
});

describe("limits of the check", () => {
    it("asks for nothing when the plan writes to no table, and says so when it could not read all cloud flows", async () => {
        const asked: string[] = [];
        const spy: DataverseClient = { getEnvironment: () => client.getEnvironment(), getJson: (url) => (asked.push(url), client.getJson(url)) };
        expect(await findAutomation(spy, [])).toEqual({ tables: [], incomplete: false });
        expect(asked).toEqual([]);

        const full = { value: Array.from({ length: 500 }, (_, i) => ({ name: `Flow ${String(i)}`, clientdata: "{}" })) };
        const many: DataverseClient = {
            getEnvironment: () => client.getEnvironment(),
            getJson: (url) => (url.includes("category eq 5") ? Promise.resolve(full) : client.getJson(url)),
        };
        expect((await findAutomation(many, ["account"])).incomplete).toBe(true);
    });
});

describe("skipping custom plug-ins", () => {
    it("sends the bypass header with every request of the run, and none without it", async () => {
        const detail: TableDetail = await loadTableDetail(client, "account");
        const scenario = addNode(emptyScenario(), "account", { x: 0, y: 0 }).scenario;
        const now = new Date("2026-12-16T09:00:00Z");
        const plain = createFakeDataverseWriter();
        await executeRun(scenario, { account: detail }, plain, { seed: 1, now });
        expect(plain.requests.every((r) => r.headers === undefined)).toBe(true);
        const bypassing = createFakeDataverseWriter();
        await executeRun(scenario, { account: detail }, bypassing, { seed: 1, now, headers: BYPASS_PLUGINS_HEADERS });
        expect(bypassing.requests.length).toBeGreaterThan(0);
        expect(bypassing.requests.every((r) => r.headers?.["MSCRM.BypassCustomPluginExecution"] === "true")).toBe(true);
    });
});

describe("the check in the run store", () => {
    it("keeps the answer of the latest check when an older one answers later", async () => {
        const fake = createFakeDataverseClient();
        const held: Array<() => void> = [];
        const slowFirst: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                // The first check (contact) waits until the test lets it go; the second one is quick.
                if (url.includes("'contact'") && held.length === 0) await new Promise<void>((resolve) => held.push(resolve));
                return fake.getJson(url);
            },
        };
        const plan = createPlanStore(createTableDetails(fake), memoryFiles().files, en.defaults);
        const run = createRunStore(createFakeDataverseWriter(), plan, undefined, slowFirst);
        await plan.getState().addTable("contact");
        const first = run.getState().checkAutomation();
        await expect.poll(() => held.length).toBe(1);
        plan.getState().removeNodes(["n1"]);
        await plan.getState().addTable("account");
        await run.getState().checkAutomation();
        expect(run.getState().automation).toEqual({ tables: [], incomplete: false });
        held[0]?.();
        await first;
        expect(run.getState().automation).toEqual({ tables: [], incomplete: false });
    });
});
