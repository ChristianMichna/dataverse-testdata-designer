/**
 * The PPTB adapter with stand-in host objects: what the tool reads from the host connection
 * and that metadata URLs reach the host unchanged.
 */
import { describe, expect, it } from "vitest";
import { createPptbDataverseClient } from "../../src/adapters/pptb/pptbDataverseClient";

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
});
