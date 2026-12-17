/** Acting as another user in a run: the user is found by full name first, and the id goes out with every request. */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { createPlanStore } from "../../src/app/planStore";
import { createRunStore } from "../../src/app/runStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { impersonationHeaders } from "../../src/core/run";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

const ANNA = "00000000-0000-4000-8000-0000000000b1";

describe("finding the user to act as", () => {
    it("answers with the id of the user as the caller header", async () => {
        expect(await impersonationHeaders(createFakeDataverseClient(), "Anna Admin")).toEqual({ MSCRMCallerID: ANNA });
    });

    it("refuses a name nobody has and a name two users have", async () => {
        await expect(impersonationHeaders(createFakeDataverseClient(), "Niemand")).rejects.toThrow('No user named "Niemand"');
        const twins = createFakeDataverseClient({
            ...demoEnvironment,
            records: {
                ...demoEnvironment.records,
                systemuser: [...(demoEnvironment.records?.systemuser ?? []), { systemuserid: "00000000-0000-4000-8000-0000000000b2", fullname: "Anna Admin" }],
            },
        });
        await expect(impersonationHeaders(twins, "Anna Admin")).rejects.toThrow("More than one user is named");
    });
});

describe("a run as another user", () => {
    async function setup(withClient: boolean) {
        const client = createFakeDataverseClient();
        const writer = createFakeDataverseWriter();
        const plan = createPlanStore(createTableDetails(client), memoryFiles().files, en.defaults);
        await plan.getState().addTable("account");
        const run = createRunStore(writer, plan, undefined, withClient ? client : undefined);
        return { writer, run };
    }

    it("sends the caller together with the plug-in bypass", async () => {
        const { writer, run } = await setup(true);
        await run.getState().start({ runAs: "Anna Admin", skipPlugins: true });
        expect(writer.requests.length).toBeGreaterThan(0);
        expect(writer.requests.every((r) => r.headers?.MSCRMCallerID === ANNA && r.headers["MSCRM.BypassCustomPluginExecution"] === "true")).toBe(true);
    });

    it("does not run as the signed-in user when it cannot look the user up", async () => {
        const { writer, run } = await setup(false);
        await run.getState().start({ runAs: "Anna Admin" });
        expect(run.getState().error).toContain("cannot look up users");
        expect(writer.requests).toEqual([]);
    });
});
