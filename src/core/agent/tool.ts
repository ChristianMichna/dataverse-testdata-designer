/**
 * The MCP tool as one function: an input with an action, an answer with a status. Everything
 * an AI can do without the tool window lives here; creating records needs the window, where
 * the user confirms (see the architecture doc). The shapes match pptb.config.json.
 */
import type { DataverseClient } from "../ports";
import { checkPlan } from "./check";
import { describeTables, findTables } from "./describe";
import { readAgentPlan } from "./planInput";

const ACTIONS = ["describe", "check", "run", "cleanup"] as const;
type Action = (typeof ACTIONS)[number];

/** Every table of a checked plan costs about 18 metadata requests; the tool is a fresh process per call and caches nothing. */
const MAX_CHECKED_TABLES = 12;

export type AgentToolResult = { status: "success"; result: object } | { status: "cancelled" } | { status: "error"; error: string; result?: object };

interface AgentToolDeps {
    client: DataverseClient;
    now: () => Date;
    seed: () => number;
}

class InputError extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

function optionalText(input: Record<string, unknown>, key: string): string | undefined {
    const value = input[key];
    if (value === undefined) return undefined;
    if (typeof value !== "string") throw new InputError(`${key} must be a text`);
    return value;
}

function optionalNumber(input: Record<string, unknown>, key: string): number | undefined {
    const value = input[key];
    if (value === undefined) return undefined;
    if (typeof value !== "number" || !Number.isFinite(value)) throw new InputError(`${key} must be a number`);
    return value;
}

function optionalNames(input: Record<string, unknown>, key: string): string[] | undefined {
    const value = input[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) throw new InputError(`${key} must be a list of table names`);
    return value;
}

export const isAction = (value: unknown): value is Action => ACTIONS.some((action) => action === value);

function actionOf(input: unknown): { action: Action; fields: Record<string, unknown> } {
    if (!isObject(input) || !isAction(input.action)) throw new InputError(`action must be one of: ${ACTIONS.join(", ")}`);
    return { action: input.action, fields: input };
}

async function describe(fields: Record<string, unknown>, client: DataverseClient): Promise<object> {
    const tables = optionalNames(fields, "tables");
    if (tables) return describeTables(client, tables, { columns: optionalText(fields, "columns") });
    return findTables(client, { search: optionalText(fields, "search"), limit: optionalNumber(fields, "limit") });
}

async function check(fields: Record<string, unknown>, deps: AgentToolDeps): Promise<object> {
    if (fields.plan === undefined) throw new InputError("check needs a plan");
    const plan = readAgentPlan(fields.plan);
    if (!plan.ok) throw new InputError(plan.error);
    const tableCount = new Set(plan.scenario.nodes.map((n) => n.table)).size;
    if (tableCount > MAX_CHECKED_TABLES)
        throw new InputError(`A check covers at most ${String(MAX_CHECKED_TABLES)} tables, the plan uses ${String(tableCount)}.`);
    const result = await checkPlan(deps.client, plan.scenario, { seed: deps.seed(), now: deps.now() });
    return { ...result, note: "The run id and the generated values are a sample; a run generates its own." };
}

export async function runAgentTool(input: unknown, deps: AgentToolDeps): Promise<AgentToolResult> {
    try {
        const { action, fields } = actionOf(input);
        if (action === "run" || action === "cleanup") {
            // The window asks the user before anything is created or deleted; an automated call has no window.
            throw new InputError(
                `${action === "run" ? "Creating" : "Deleting"} records needs the user's confirmation in the tool window. Call the tool again with the plan${action === "cleanup" ? ", the runId" : ""} and __pptb.executionMode set to windowed.`,
            );
        }
        if (!(await deps.client.getEnvironment()))
            throw new InputError("No connection is selected in Power Platform ToolBox. Select one for this tool and call again.");
        return { status: "success", result: action === "describe" ? await describe(fields, deps.client) : await check(fields, deps) };
    } catch (error) {
        return errorAnswer(error);
    }
}

export function errorAnswer(error: unknown): AgentToolResult {
    return { status: "error", error: error instanceof Error ? error.message : String(error) };
}
