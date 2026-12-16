/**
 * Everything that would make a run fail, found before anything is created: the plan checked
 * against the metadata of the target environment. Collections may come from another
 * environment, so nothing here trusts what the file says.
 */
import type { TableDetail } from "../metadata";
import { fitsColumn, PATTERN_NUMBER, statusChoices } from "./fields";
import { prefixColumn, PREFIX_LENGTH } from "./identifier";
import type { FieldSetting, PlanNode, Scenario } from "./model";
import { buildPlan } from "./planner";

export type IssueCode =
    "table-unavailable" | "unknown-column" | "invalid-value" | "invalid-status" | "unknown-lookup" | "required-lookup" | "no-prefix-column" | "prefix-too-long";

export interface Issue {
    nodeId: string;
    code: IssueCode;
    /** The column the issue is about, if any. */
    column: string | null;
}

/** The longest text a setting produces for a card with `total` records. */
function longestText(setting: FieldSetting, total: number): number | null {
    if (setting.kind === "pattern") return setting.pattern.replaceAll(PATTERN_NUMBER, String(total)).length;
    return typeof setting.value === "string" ? setting.value.length : null;
}

function nodeIssues(scenario: Scenario, node: PlanNode, detail: TableDetail, total: number): Issue[] {
    const issues: Issue[] = [];
    const issue = (code: IssueCode, column: string | null = null) => issues.push({ nodeId: node.id, code, column });

    for (const [name, setting] of Object.entries(node.fields)) {
        const column = detail.columns.find((c) => c.logicalName === name);
        if (!column) issue("unknown-column", name);
        else if (!fitsColumn(column, setting)) issue("invalid-value", name);
    }
    if (node.status && !statusChoices(detail.columns).some((c) => c.state === node.status?.state && c.reason === node.status.reason)) {
        issue("invalid-status");
    }

    const bound = scenario.edges.filter((e) => e.from === node.id);
    for (const edge of bound) if (!detail.lookups.some((l) => l.column === edge.column)) issue("unknown-lookup", edge.column);
    for (const lookup of detail.lookups) {
        // The owner defaults to the user who runs the plan.
        const required = lookup.requiredLevel === "required" || lookup.requiredLevel === "system";
        if (required && lookup.type !== "owner" && !bound.some((e) => e.column === lookup.column)) issue("required-lookup", lookup.column);
    }

    const prefix = prefixColumn(detail);
    if (!prefix) issue("no-prefix-column");
    else {
        const column = detail.columns.find((c) => c.logicalName === prefix);
        const setting = node.fields[prefix];
        const length = setting && issues.every((i) => i.column !== prefix) ? longestText(setting, total) : null;
        const max = column?.type === "text" ? column.maxLength : null;
        if (length !== null && max !== null && PREFIX_LENGTH + length > max) issue("prefix-too-long", prefix);
    }
    return issues;
}

/** All problems of a scenario, card by card in plan order of the cards. */
export function validateScenario(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>): Issue[] {
    const totals = new Map(buildPlan(scenario).flatMap((level) => level.map((step) => [step.nodeId, step.total] as const)));
    return scenario.nodes.flatMap((node) => {
        const detail = tables[node.table];
        return detail
            ? nodeIssues(scenario, node, detail, totals.get(node.id) ?? node.count)
            : [{ nodeId: node.id, code: "table-unavailable" as const, column: null }];
    });
}
