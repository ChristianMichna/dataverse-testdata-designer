/**
 * Things worth a second look that do not stop a run: the plan is valid, the user is just told. Unlike an issue
 * (validation.ts) a warning never disables "Start run".
 */
import type { Scenario } from "./model";
import { totalRecords } from "./planner";

/** A run that creates more records than this in total gets a warning: it takes long, and it is easy to get there by multiplying counts. */
export const MANY_RECORDS_WARNING_THRESHOLD = 1000;

export interface PlanWarning {
    kind: "warning";
    code: "many-records";
    /** How many records the whole run creates. */
    records: number;
}

/** The warnings of a plan, most important first; empty for a plan that is nothing to worry about. */
export function planWarnings(scenario: Scenario): PlanWarning[] {
    const records = totalRecords(scenario);
    return records > MANY_RECORDS_WARNING_THRESHOLD ? [{ kind: "warning", code: "many-records", records }] : [];
}
