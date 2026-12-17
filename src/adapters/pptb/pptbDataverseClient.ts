/**
 * DataverseClient on top of the PPTB host APIs. The host signs in and attaches the
 * token; the tool never sees it. queryData takes a URL relative to /api/data/v9.x/,
 * which is exactly what the core builds. Works in the PPTB desktop app and the PPTB
 * VS Code extension alike.
 */
import type { DataverseClient, DataverseWriter, EnvironmentInfo } from "../../core/ports";

type DataverseHost = Pick<DataverseAPI.API, "queryData">;
type ToolboxHost = { connections: Pick<ToolBoxAPI.ConnectionsAPI, "getActiveConnection"> };

export function createPptbDataverseClient(dataverse: DataverseHost, toolbox: ToolboxHost): DataverseClient {
    return {
        async getEnvironment(): Promise<EnvironmentInfo | null> {
            const connection = await toolbox.connections.getActiveConnection();
            if (!connection) return null;
            return { name: connection.name, url: connection.url, stage: connection.environment };
        },
        async getJson(relativeUrl: string): Promise<unknown> {
            return dataverse.queryData(relativeUrl);
        },
    };
}

/** DataverseWriter on the host's create, update, associate and execute. */
export function createPptbDataverseWriter(dataverse: Pick<DataverseAPI.API, "create" | "update" | "delete" | "execute" | "associate">): DataverseWriter {
    return {
        async create(table, record, headers) {
            return (await (headers ? dataverse.create(table, record, undefined, { ...headers }) : dataverse.create(table, record))).id;
        },
        async update(table, id, record, headers) {
            await (headers ? dataverse.update(table, id, record, undefined, { ...headers }) : dataverse.update(table, id, record));
        },
        async delete(table, id, headers) {
            await (headers ? dataverse.delete(table, id, undefined, { ...headers }) : dataverse.delete(table, id));
        },
        async associate({ table, id, relationship, otherTable, otherId }) {
            // Hosts differ in what they offer (the VS Code extension has no batch either); one clear message beats an error per pair.
            if (typeof dataverse.associate !== "function") throw new Error("This host cannot link records through a many-to-many relationship.");
            await dataverse.associate(table, id, relationship, otherTable, otherId);
        },
        async execute({ name, bound, parameters }, headers) {
            const request = { operationName: name, operationType: "action", entityName: bound?.table, entityId: bound?.id, parameters } as const;
            await (headers ? dataverse.execute(request, undefined, { ...headers }) : dataverse.execute(request));
        },
    };
}

/** True when the tool runs inside a PPTB host. */
export function hasPptbHost(): boolean {
    return typeof window !== "undefined" && "dataverseAPI" in window && "toolboxAPI" in window;
}

/** Host light/dark mode; "light" outside PPTB or when the host cannot tell. */
export async function pptbThemeMode(): Promise<"light" | "dark"> {
    try {
        return hasPptbHost() ? await window.toolboxAPI.utils.getCurrentTheme() : "light";
    } catch {
        return "light";
    }
}
