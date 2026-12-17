/**
 * The answer to an AI after a run: what was created, what failed and the cleanup queries of the
 * run. Ids are listed for the first records of each card only, because the prefix finds all the others.
 * A run that broke off with an error still lists what exists, so the AI can tell the user what to clean up.
 */
import type { TableDetail } from "../metadata";
import { cleanupQueries, type Scenario } from "../plan";
import type { CreatedEvent, FailureEvent, RunResult } from "../run";
import type { AgentToolResult } from "./tool";

const LISTED_IDS_PER_CARD = 20;
const LISTED_FAILURES = 20;

interface FinishedRun {
    scenario: Scenario;
    tables: Readonly<Record<string, TableDetail>>;
    runId: string;
    /** Null when the run broke off with an error before it could count. */
    result: RunResult | null;
    created: readonly CreatedEvent[];
    failures: readonly FailureEvent[];
    error: string | null;
}

export function runAnswer(run: FinishedRun): AgentToolResult {
    const { scenario, tables, runId, error } = run;
    const failed = run.failures.filter((e) => e.outcome === "failed").length;
    const result = {
        runId,
        created: run.result?.created ?? run.created.length,
        associated: run.result?.associated ?? 0,
        failed: run.result?.failed ?? failed,
        skipped: run.result?.skipped ?? run.failures.filter((e) => e.outcome === "skipped").length,
        aborted: run.result?.aborted ?? false,
        cards: scenario.nodes.map((node) => {
            const ids = run.created.filter((e) => e.nodeId === node.id).map((e) => e.id);
            return { node: node.id, table: node.table, alias: node.alias, created: ids.length, ids: ids.slice(0, LISTED_IDS_PER_CARD) };
        }),
        failures: run.failures.slice(0, LISTED_FAILURES).map((e) => ({
            node: e.nodeId,
            number: e.number,
            ...(e.link ? { link: { relationship: e.link.relationship, otherNode: e.link.otherNodeId, otherNumber: e.link.otherNumber } } : {}),
            message:
                e.outcome === "failed"
                    ? e.message
                    : e.link
                      ? `the remaining links through ${e.link.relationship} were not tried after repeated failures`
                      : "skipped because a record it links to was not created",
        })),
        failuresTruncated: run.failures.length > LISTED_FAILURES,
        cleanup: cleanupQueries(scenario, tables, runId),
    };
    return error === null ? { status: "success", result } : { status: "error", error: `The run stopped on an error: ${error}`, result };
}
