/**
 * The automated entry PPTB calls for an AI: the exported invokeHeadless with host objects on
 * globalThis, and the declared contract it has to keep (pptb.config.json).
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { invokeHeadless } from "../../src/headless";

interface Config {
    invocation: {
        prefill: { properties: Record<string, { enum?: string[]; required?: boolean }> };
        returnTopic: { properties: Record<string, { enum?: string[] }> };
    };
    agents: { invokable: boolean; headless: boolean; modes: string[]; executionModes: string[]; headlessEntry: string };
}
const config = JSON.parse(readFileSync("pptb.config.json", "utf8")) as Config;

const fake = createFakeDataverseClient();
const progress: Array<[number, string]> = [];
const logs: string[] = [];
const context = {
    toolId: "dataverse-testdata-designer",
    toolName: "Dataverse Testdata Designer",
    invocationMode: "two-way",
    updateProgress: (percent: number, message: string) => progress.push([percent, message]),
    logger: { info: (message: string) => logs.push(message), warn: (message: string) => logs.push(message), error: (message: string) => logs.push(message) },
};

function installHost(connected: boolean) {
    Object.assign(globalThis, {
        dataverseAPI: { queryData: (url: string) => fake.getJson(url) },
        toolboxAPI: {
            connections: {
                getActiveConnection: () =>
                    Promise.resolve(connected ? { id: "1", name: "Demo", url: "https://demo.crm4.dynamics.com", environment: "Dev" } : null),
            },
        },
    });
}

afterEach(() => {
    Reflect.deleteProperty(globalThis, "dataverseAPI");
    Reflect.deleteProperty(globalThis, "toolboxAPI");
    progress.length = 0;
    logs.length = 0;
});

describe("invokeHeadless", () => {
    it("answers an action through the host connection, within the declared return topic", async () => {
        installHost(true);
        const answer = await invokeHeadless({ action: "describe", search: "kontakt" }, context);
        expect(answer).toMatchObject({ status: "success", result: { tables: [{ name: "contact" }] } });
        expect(Object.keys(answer).every((key) => key in config.invocation.returnTopic.properties)).toBe(true);
        expect(config.invocation.returnTopic.properties.status?.enum).toContain(answer.status);
        expect(progress.at(-1)?.[0]).toBe(100);
    });

    it("says so when no connection is selected in PPTB", async () => {
        installHost(false);
        const answer = await invokeHeadless({ action: "describe" }, context);
        expect(answer).toEqual({ status: "error", error: expect.stringContaining("connection") as string });
    });

    it("logs which action ran and how it ended, so PPTB's invocation details show something", async () => {
        installHost(true);
        await invokeHeadless({ action: "describe", search: "kontakt" }, context);
        expect(logs).toEqual(["Testdata Designer: action describe", "Testdata Designer: describe finished with status success"]);
    });

    it("logs the reason when a run ends in an error, and no unknown action text", async () => {
        installHost(false);
        await invokeHeadless({ action: "describe" }, context);
        expect(logs.at(-1)).toMatch(/finished with status error: .*connection/);
        logs.length = 0;
        await invokeHeadless({ action: "Geheim-Aktion" }, context);
        expect(logs.join("\n")).not.toContain("Geheim");
    });

    it("keeps record data and tokens out of the log", async () => {
        installHost(true);
        // PPTB may pass more than the entry reads, such as the caller's token.
        const hostContext = { ...context, authToken: "secret-token" };
        await invokeHeadless({ action: "check", plan: { nodes: [{ table: "contact", fields: { lastname: "Geheim" } }] } }, hostContext);
        expect(logs.join("\n")).not.toMatch(/Geheim|secret-token/);
    });

    it("keeps record data out of the log when a plan is refused", async () => {
        installHost(true);
        await invokeHeadless({ action: "check", plan: { nodes: [{ table: "contact", fields: { lastname: { kind: "bogus", value: "Geheim" } } }] } }, context);
        expect(logs.join("\n")).toContain("finished with status error");
        expect(logs.join("\n")).not.toContain("Geheim");
    });
});

describe("pptb.config.json", () => {
    it("opens the tool to agents with an automated entry", () => {
        expect(config.agents).toMatchObject({ invokable: true, headless: true, headlessEntry: "dist/headless.cjs" });
        expect([...config.agents.executionModes].sort()).toEqual(["headless", "windowed"]);
        expect(config.agents.modes).toEqual(["two-way"]);
    });

    it("declares exactly the actions the tool handles", async () => {
        installHost(true);
        const declared = config.invocation.prefill.properties.action?.enum ?? [];
        expect(config.invocation.prefill.properties.action?.required).toBe(true);
        expect(declared).toEqual(["describe", "check", "run", "cleanup"]);
        const unknown = await invokeHeadless({ action: "delete" }, context);
        expect(unknown.status === "error" ? unknown.error : "").toContain(declared.join(", "));
    });
});
