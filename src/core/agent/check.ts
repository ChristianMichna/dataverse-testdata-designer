/**
 * Checking a plan for an AI before anything is created: the order and size of the run, every
 * problem in words it can act on, and the first generated records. Reads metadata only.
 */
import { createRunId, previewRun } from "../generate";
import { loadTableDetail, type TableDetail } from "../metadata";
import { estimateRun, resolveExistingRecords, type RunEstimate } from "../run";
import {
    buildPlan,
    MAX_ASSOCIATIONS,
    MAX_RECORDS_PER_CARD,
    RUN_ID_LENGTH,
    runPrefix,
    validateScenario,
    type Issue,
    type IssueCode,
    type Scenario,
} from "../plan";
import type { DataverseClient } from "../ports";

interface CheckOptions {
    seed: number;
    now: Date;
    /** First records of each card in the preview. */
    previewPerCard?: number;
}

interface PlanProblem {
    node: string;
    table: string;
    column: string | null;
    code: IssueCode | "existing-not-found";
    message: string;
}

interface PreviewLine {
    node: string;
    /** 1-based number within the card. */
    number: number;
    values: Record<string, string | number | boolean>;
    /** The record each bound lookup points to, as `<node>#<number>`. */
    links: Record<string, string>;
}

interface PlanCheck {
    /** True when a run of the plan would not fail on anything the check can see. */
    ok: boolean;
    runId: string;
    totalRecords: number;
    /** Cards in creation order: every level only points to earlier levels. */
    levels: Array<Array<{ node: string; table: string; alias: string | null; records: number }>>;
    problems: PlanProblem[];
    /** Empty while the plan has problems. */
    preview: PreviewLine[];
    /** What the run costs, worked out for a host with batches; null while the plan has problems. */
    estimate: RunEstimate | null;
}

const DEFAULT_PREVIEW_PER_CARD = 3;

const PROBLEM_TEXT: Record<IssueCode, (table: string, column: string) => string> = {
    "metadata-failed": (t) => `Table "${t}" does not exist in this environment, or its metadata could not be loaded.`,
    "unknown-column": (t, c) => `Column "${c}" does not exist on "${t}". Describe the table to see its columns.`,
    "invalid-value": (t, c) => `The value for "${c}" on "${t}" does not fit the column: check its type, length, range and allowed options.`,
    "too-long": (_t, c) => `The value for "${c}" would exceed the column length for the last record of this card.`,
    "invalid-status": (t) => `The target status does not belong to "${t}". Describe the table to see its statuses.`,
    "status-unreachable": (t) => `The allowed status transitions of "${t}" do not lead to the target status.`,
    "unknown-lookup": (t, c) => `Lookup "${c}" does not exist on "${t}". Describe the table to see its lookups.`,
    "lookup-target": (t, c) => `Lookup "${c}" on "${t}" cannot point to that table.`,
    "required-lookup": (t, c) => `Lookup "${c}" on "${t}" is required: add an edge for it.`,
    "bad-reference": (t, c) =>
        `The pattern for "${c}" on "${t}" uses {lookup.column}, but that lookup is not bound on this card, or the parent card does not fill that column. Name a lookup that has an edge and a column the parent card sets or requires.`,
    "unknown-relationship": (t, c) =>
        `"${t}" has no many-to-many relationship "${c}" to the table of the other card. Describe the table to see its relationships.`,
    "too-many-associations": (t, c) =>
        `The link "${c}" from "${t}" would join more than ${String(MAX_ASSOCIATIONS)} pairs of records. Lower a count or use mode "turn".`,
    "no-prefix-column": (t) => `"${t}" has no writable text column for the run prefix.`,
    "prefix-too-long": (_t, c) => `The value for "${c}" is too long to leave room for the run prefix ${runPrefix("X".repeat(RUN_ID_LENGTH))}.`,
    "existing-incomplete": (t) => `The card of "${t}" stands for an existing record but names no column and value to find it.`,
    "too-many-records": (t) =>
        `The card of "${t}" would create more than ${String(MAX_RECORDS_PER_CARD)} records in one run: lower a count or the plan factor, per-parent counts multiply.`,
};

function toProblem(issue: Issue, scenario: Scenario): PlanProblem {
    const table = scenario.nodes.find((n) => n.id === issue.nodeId)?.table ?? "";
    return { node: issue.nodeId, table, column: issue.column, code: issue.code, message: PROBLEM_TEXT[issue.code](table, issue.column ?? "") };
}

export async function checkPlan(client: DataverseClient, scenario: Scenario, options: CheckOptions): Promise<PlanCheck> {
    const names = [...new Set(scenario.nodes.map((n) => n.table))];
    const loaded = await Promise.allSettled(names.map((name) => loadTableDetail(client, name)));
    const tables: Record<string, TableDetail> = {};
    const failed: string[] = [];
    loaded.forEach((result, i) => {
        const name = names[i] ?? "";
        if (result.status === "fulfilled") tables[name] = result.value;
        else failed.push(name);
    });

    const problems = validateScenario(scenario, tables, failed).map((issue) => toProblem(issue, scenario));
    // Only a plan that is otherwise sound looks its existing records up: a lookup needs a complete card.
    if (problems.length === 0) {
        const { unresolved } = await resolveExistingRecords(scenario, tables, client);
        for (const { nodeId, message } of unresolved) {
            problems.push({ node: nodeId, table: scenario.nodes.find((n) => n.id === nodeId)?.table ?? "", column: null, code: "existing-not-found", message });
        }
    }
    const levels = buildPlan(scenario).map((level) =>
        level.map((step) => ({
            node: step.nodeId,
            table: step.table,
            alias: scenario.nodes.find((n) => n.id === step.nodeId)?.alias ?? null,
            records: step.total,
        })),
    );
    const totalRecords = levels.flat().reduce((sum, step) => sum + step.records, 0);
    const preview =
        problems.length > 0
            ? []
            : previewRun(scenario, tables, {
                  seed: options.seed,
                  now: options.now,
                  maxPerCard: options.previewPerCard ?? DEFAULT_PREVIEW_PER_CARD,
              }).records.map((r) => ({
                  node: r.nodeId,
                  number: r.number,
                  values: r.values,
                  links: Object.fromEntries(Object.entries(r.links).map(([column, ref]) => [column, `${ref.nodeId}#${String(ref.number)}`])),
              }));
    const estimate = problems.length > 0 ? null : estimateRun(scenario, tables, { batches: true });
    return { ok: problems.length === 0, runId: createRunId(options.seed), totalRecords, levels, problems, preview, estimate };
}
