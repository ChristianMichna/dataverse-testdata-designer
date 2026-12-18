/**
 * A request to clean up after a run: the plan the run used (it names the tables and their order) and the run id from the
 * run's answer. One run only: an AI cannot ask for every run to be deleted.
 */
import { RUN_ID_LENGTH, type Scenario } from "../plan";
import { readAgentPlan } from "./planInput";

type CleanupRequestResult = { ok: true; name: string; scenario: Scenario; runId: string } | { ok: false; error: string };

const RUN_ID = new RegExp(`^[A-Z0-9]{${String(RUN_ID_LENGTH)}}$`);

export function readCleanupRequest(input: Record<string, unknown>): CleanupRequestResult {
    const { runId } = input;
    if (typeof runId !== "string" || !RUN_ID.test(runId))
        return { ok: false, error: `runId must be the run id of an earlier run: ${String(RUN_ID_LENGTH)} capital letters or digits` };
    if (input.plan === undefined) return { ok: false, error: "cleanup needs the plan the run used" };
    const plan = readAgentPlan(input.plan);
    return plan.ok ? { ok: true, name: plan.name, scenario: plan.scenario, runId } : plan;
}
