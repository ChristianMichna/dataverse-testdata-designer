/**
 * The PPTB adapter with stand-in host objects: what the tool reads from the host connection
 * and that metadata URLs reach the host unchanged.
 */
import { describe, expect, it } from "vitest";
import { createPptbDataverseClient, createPptbDataverseWriter } from "../../src/adapters/pptb/pptbDataverseClient";

type Connection = Awaited<ReturnType<ToolBoxAPI.ConnectionsAPI["getActiveConnection"]>>;

function host(connection: Connection) {
    const urls: string[] = [];
    const dataverse = {
        queryData: (url: string) => {
            urls.push(url);
            return Promise.resolve({ value: [] });
        },
    } as unknown as Pick<DataverseAPI.API, "queryData">;
    const toolbox = { connections: { getActiveConnection: () => Promise.resolve(connection) } };
    return { client: createPptbDataverseClient(dataverse, toolbox), urls };
}

describe("PPTB Dataverse client", () => {
    it("names the active connection with its stage", async () => {
        const { client } = host({ id: "1", name: "Contoso DEV", url: "https://contoso.crm4.dynamics.com", environment: "Dev" });
        expect(await client.getEnvironment()).toEqual({ name: "Contoso DEV", url: "https://contoso.crm4.dynamics.com", stage: "Dev" });
    });

    it("reports no environment when the host has no active connection", async () => {
        const { client } = host(null);
        expect(await client.getEnvironment()).toBeNull();
    });

    it("passes metadata URLs to the host unchanged", async () => {
        const { client, urls } = host(null);
        await client.getJson("EntityDefinitions?$select=LogicalName");
        expect(urls).toEqual(["EntityDefinitions?$select=LogicalName"]);
    });

    it("says clearly that a host without association support cannot link records", async () => {
        const noop = () => Promise.resolve({ id: "x" });
        const writer = createPptbDataverseWriter({ create: noop, update: () => Promise.resolve(), execute: () => Promise.resolve({}) } as never);
        await expect(
            writer.associate({ table: "team", id: "t", relationship: "teammembership_association", otherTable: "systemuser", otherId: "u" }),
        ).rejects.toThrow("This host cannot link records");
    });

    it("creates, updates, associates and runs actions through the host and returns the id the host reports", async () => {
        const calls: unknown[][] = [];
        const writer = createPptbDataverseWriter({
            create: (...args: unknown[]) => {
                calls.push(["create", ...args]);
                return Promise.resolve({ id: "c0ffee00-0000-0000-0000-000000000001" });
            },
            update: (...args: unknown[]) => {
                calls.push(["update", ...args]);
                return Promise.resolve();
            },
            execute: (...args: unknown[]) => {
                calls.push(["execute", ...args]);
                return Promise.resolve({});
            },
            associate: (...args: unknown[]) => {
                calls.push(["associate", ...args]);
                return Promise.resolve();
            },
        });
        const id = await writer.create("account", { name: "TDG-ABCDE-Firma" });
        await writer.update("account", id, { statecode: 1, statuscode: 2 });
        await writer.associate({ table: "systemuser", id, relationship: "systemuserroles_association", otherTable: "role", otherId: "r0" });
        await writer.execute({ name: "QualifyLead", bound: { table: "lead", id }, parameters: { CreateAccount: false } });
        expect(calls).toEqual([
            ["create", "account", { name: "TDG-ABCDE-Firma" }],
            ["update", "account", "c0ffee00-0000-0000-0000-000000000001", { statecode: 1, statuscode: 2 }],
            ["associate", "systemuser", "c0ffee00-0000-0000-0000-000000000001", "systemuserroles_association", "role", "r0"],
            [
                "execute",
                {
                    operationName: "QualifyLead",
                    operationType: "action",
                    entityName: "lead",
                    entityId: "c0ffee00-0000-0000-0000-000000000001",
                    parameters: { CreateAccount: false },
                },
            ],
        ]);
    });

    describe("many records at once", () => {
        const single = {
            create: () => Promise.resolve({ id: "x" }),
            update: () => Promise.resolve(),
            execute: () => Promise.resolve({}),
            associate: () => Promise.resolve(),
        };

        it("offers createMany and updateMany when the host has createMultiple and updateMultiple, and names the record type", async () => {
            const calls: unknown[][] = [];
            const writer = createPptbDataverseWriter({
                ...single,
                createMultiple: (...args: unknown[]) => {
                    calls.push(["createMultiple", ...args]);
                    return Promise.resolve(["id-1", "id-2"]);
                },
                updateMultiple: (...args: unknown[]) => {
                    calls.push(["updateMultiple", ...args]);
                    return Promise.resolve();
                },
            });
            expect(await writer.createMany?.("contact", [{ lastname: "A" }, { lastname: "B" }])).toEqual(["id-1", "id-2"]);
            await writer.updateMany?.("contact", [{ contactid: "id-1", statecode: 1 }]);
            expect(calls).toEqual([
                [
                    "createMultiple",
                    "contact",
                    [
                        { "@odata.type": "Microsoft.Dynamics.CRM.contact", lastname: "A" },
                        { "@odata.type": "Microsoft.Dynamics.CRM.contact", lastname: "B" },
                    ],
                ],
                ["updateMultiple", "contact", [{ "@odata.type": "Microsoft.Dynamics.CRM.contact", contactid: "id-1", statecode: 1 }]],
            ]);
        });

        it("offers neither on a host without them, such as the VS Code extension", () => {
            const writer = createPptbDataverseWriter(single);
            expect(writer.createMany).toBeUndefined();
            expect(writer.updateMany).toBeUndefined();
        });
    });
});
