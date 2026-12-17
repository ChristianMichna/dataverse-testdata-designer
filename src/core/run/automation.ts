/**
 * Automation that reacts when a run creates or updates records: plug-in steps, classic workflows and cloud
 * flows on the tables of the plan. Read before the run, so the confirmation can warn that records may be
 * changed, slowed down or refused, and offer to skip the custom plug-ins. The queries are built here so the
 * fake, PPTB and a live environment answer the same URLs.
 */
import type { DataverseClient, RequestHeaders } from "../ports";

/** Skips the custom plug-ins of a request. The user needs the "Bypass Custom Business Logic" privilege; workflows and flows still run. */
export const BYPASS_PLUGINS_HEADERS: RequestHeaders = { "MSCRM.BypassCustomPluginExecution": "true" };

/** What reacts to the records of one table. Names, as the environment shows them. */
interface TableAutomation {
    table: string;
    /** Active custom plug-in steps on create or update. */
    plugins: string[];
    /** Published classic workflows of the table. */
    workflows: string[];
    /** Active cloud flows that start when a row of the table is added or changed. */
    flows: string[];
}

export interface AutomationReport {
    /** Only the tables that have something. */
    tables: TableAutomation[];
    /** True when a query was refused (for example for lack of privileges): the list may be incomplete. */
    incomplete: boolean;
}

const WRITE_MESSAGES = new Set(["Create", "Update"]);
/** Cloud flows are found by their trigger in the flow definition, so one query reads them all; this many are looked at. */
const CLOUD_FLOW_LIMIT = 500;

export const pluginStepsUrl = (table: string) =>
    `sdkmessageprocessingsteps?$select=name,stage,mode,ishidden&$expand=sdkmessageid($select=name)&$filter=statecode eq 0 and sdkmessagefilterid/primaryobjecttypecode eq '${table}'`;
export const workflowsUrl = (table: string) => `workflows?$select=name&$filter=category eq 0 and statecode eq 1 and primaryentity eq '${table}'`;
export const cloudFlowsUrl = () => `workflows?$select=name,clientdata&$filter=category eq 5 and statecode eq 1&$top=${String(CLOUD_FLOW_LIMIT)}`;

type Rows = { value?: Array<Record<string, unknown>> };
const rowsOf = (answer: unknown) => (answer as Rows).value ?? [];
const UNNAMED = "?";
const nameOf = (row: Record<string, unknown>) => (typeof row.name === "string" ? row.name : UNNAMED);
const unique = (names: string[]) => [...new Set(names)];

/** Plug-in steps of the platform are hidden; the others, on a write message, are the project's own. */
function customWriteSteps(rows: Array<Record<string, unknown>>): string[] {
    const writes = rows.filter((row) => {
        const message = (row.sdkmessageid as { name?: unknown } | undefined)?.name;
        const hidden = (row.ishidden as { Value?: unknown } | undefined)?.Value === true;
        return typeof message === "string" && WRITE_MESSAGES.has(message) && !hidden;
    });
    return unique(writes.map(nameOf));
}

/** The tables a cloud flow starts on, read from the definition: `"subscriptionRequest/entityname": "<table>"`. */
const FLOW_TABLE = /"subscriptionRequest\/entityname"\s*:\s*"(\w+)"/g;

export async function findAutomation(client: DataverseClient, tables: readonly string[]): Promise<AutomationReport> {
    if (tables.length === 0) return { tables: [], incomplete: false };
    let incomplete = false;
    const read = async (url: string) => {
        try {
            return rowsOf(await client.getJson(url));
        } catch {
            incomplete = true;
            return [];
        }
    };
    const flowRows = await read(cloudFlowsUrl());
    // More flows than the query reads: the ones left out may start on these tables.
    if (flowRows.length >= CLOUD_FLOW_LIMIT) incomplete = true;
    const flowsByTable = new Map<string, string[]>();
    for (const row of flowRows) {
        if (typeof row.clientdata !== "string") continue;
        for (const [, table] of row.clientdata.matchAll(FLOW_TABLE)) {
            if (table) flowsByTable.set(table, [...(flowsByTable.get(table) ?? []), nameOf(row)]);
        }
    }
    const found = await Promise.all(
        unique([...tables]).map(async (table): Promise<TableAutomation> => ({
            table,
            plugins: customWriteSteps(await read(pluginStepsUrl(table))),
            workflows: unique((await read(workflowsUrl(table))).map(nameOf)),
            flows: unique(flowsByTable.get(table) ?? []),
        })),
    );
    return { tables: found.filter((t) => t.plugins.length + t.workflows.length + t.flows.length > 0), incomplete };
}
