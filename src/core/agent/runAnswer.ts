/**
 * The answer to an AI after a run: what was created, what failed and the cleanup queries of the
 * run. Ids are listed for the first records of each card only, because the prefix finds all the others.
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
    result: RunResult;
    created: readonly CreatedEvent[];
    failures: readonly FailureEvent[];
}

export function runAnswer(run: FinishedRun): AgentToolResult {
    const { scenario, tables, result } = run;
    return {
        status: "success",
        result: {
            runId: result.runId,
            created: result.created,
            failed: result.failed,
            skipped: result.skipped,
            aborted: result.aborted,
            cards: scenario.nodes.map((node) => {
                const ids = run.created.filter((e) => e.nodeId === node.id).map((e) => e.id);
                return { node: node.id, table: node.table, alias: node.alias, created: ids.length, ids: ids.slice(0, LISTED_IDS_PER_CARD) };
            }),
            failures: run.failures.slice(0, LISTED_FAILURES).map((e) => ({
                node: e.nodeId,
                number: e.number,
                message: e.outcome === "failed" ? e.message : "skipped because a record it links to was not created",
            })),
            cleanup: cleanupQueries(scenario, tables, result.runId),
        },
    };
}
