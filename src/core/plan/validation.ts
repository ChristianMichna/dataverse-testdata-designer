/**
 * Everything that would make a run fail, found before anything is created: the plan checked
 * against the metadata of the target environment. Collections may come from another
 * environment, so nothing here trusts what the file says.
 */
import type { ColumnInfo, TableDetail } from "../metadata";
import { fitsColumn, PATTERN_NUMBER, statusChoices } from "./fields";
import { prefixColumn, PREFIX_LENGTH } from "./identifier";
import type { FieldSetting, PlanNode, Scenario } from "./model";
import { recordTotals } from "./planner";

export type IssueCode =
    | "metadata-failed"
    | "unknown-column"
    | "invalid-value"
    | "too-long"
    | "invalid-status"
    | "unknown-lookup"
    | "lookup-target"
    | "required-lookup"
    | "no-prefix-column"
    | "prefix-too-long";

export interface Issue {
    nodeId: string;
    code: IssueCode;
    /** The column the issue is about, if any. */
    column: string | null;
}

/** The longest text a setting produces for a card with `total` records; null for non-text values. */
function longestText(setting: FieldSetting, total: number): number | null {
    if (setting.kind === "pattern") return setting.pattern.replaceAll(PATTERN_NUMBER, String(total)).length;
    return typeof setting.value === "string" ? setting.value.length : null;
}

const maxLengthOf = (column: ColumnInfo) => (column.type === "text" || column.type === "memo" ? column.maxLength : null);

function nodeIssues(scenario: Scenario, node: PlanNode, detail: TableDetail, total: number): Issue[] {
    const issues: Issue[] = [];
    const issue = (code: IssueCode, column: string | null = null) => issues.push({ nodeId: node.id, code, column });
    const prefix = prefixColumn(detail);

    for (const [name, setting] of Object.entries(node.fields)) {
        const column = detail.columns.find((c) => c.logicalName === name);
        if (!column) {
            issue("unknown-column", name);
            continue;
        }
        if (!fitsColumn(column, setting)) {
            issue("invalid-value", name);
            continue;
        }
        // The value must fit for the last record number, and the prefix column also holds TDG-<RunID>-.
        const length = longestText(setting, total);
        const max = maxLengthOf(column);
        const reserved = name === prefix ? PREFIX_LENGTH : 0;
        if (length !== null && max !== null && length + reserved > max) issue(name === prefix ? "prefix-too-long" : "too-long", name);
    }

    const status = node.status;
    if (status && !statusChoices(detail.columns).some((c) => c.state === status.state && c.reason === status.reason)) issue("invalid-status");

    const bound = scenario.edges.filter((e) => e.from === node.id);
    for (const edge of bound) {
        const lookup = detail.lookups.find((l) => l.column === edge.column);
        if (!lookup) issue("unknown-lookup", edge.column);
        else if (!lookup.targets.some((t) => t.table === edge.targetTable)) issue("lookup-target", edge.column);
    }
    for (const lookup of detail.lookups) {
        // The owner defaults to the user who runs the plan.
        const required = lookup.requiredLevel === "required" || lookup.requiredLevel === "system";
        if (required && lookup.type !== "owner" && !bound.some((e) => e.column === lookup.column)) issue("required-lookup", lookup.column);
    }

    if (!prefix) issue("no-prefix-column");
    return issues;
}

/**
 * All problems of a scenario, card by card. Cards whose table metadata is still loading are
 * skipped; `failedTables` names the tables whose metadata could not be loaded.
 */
export function validateScenario(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>, failedTables: readonly string[]): Issue[] {
    const totals = recordTotals(scenario);
    return scenario.nodes.flatMap((node): Issue[] => {
        const detail = tables[node.table];
        if (detail) return nodeIssues(scenario, node, detail, totals.get(node.id) ?? 0);
        return failedTables.includes(node.table) ? [{ nodeId: node.id, code: "metadata-failed", column: null }] : [];
    });
}
