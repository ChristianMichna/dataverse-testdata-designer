/**
 * Everything that would make a run fail, found before anything is created: the plan checked
 * against the metadata of the target environment. Collections may come from another
 * environment, so nothing here trusts what the file says.
 */
import { isLookupRequired, type TableDetail } from "../metadata";
import { canFindBy, fitsColumn, maxLengthOf, PATTERN_NUMBER, statusChoices, statusPath } from "./fields";
import { prefixColumn, PREFIX_LENGTH } from "./identifier";
import type { ExistingRecord, FieldSetting, PlanNode, Scenario } from "./model";
import { recordTotals } from "./planner";

export type IssueCode =
    | "metadata-failed"
    | "unknown-column"
    | "invalid-value"
    | "too-long"
    | "invalid-status"
    | "status-unreachable"
    | "unknown-lookup"
    | "lookup-target"
    | "required-lookup"
    | "no-prefix-column"
    | "prefix-too-long"
    | "too-many-records"
    | "existing-incomplete";

/**
 * Most records one card may create in a run (a limit per card on purpose: it stops the multiplication). Counts multiply along per-parent lookups, so a few
 * harmless-looking cards can add up to millions; Dataverse's request limits make a run that big
 * pointless, and generating it would exhaust the memory of the tool.
 */
export const MAX_RECORDS_PER_CARD = 10_000;

export interface Issue {
    nodeId: string;
    code: IssueCode;
    /** The column the issue is about, if any. */
    column: string | null;
}

/** The longest text a setting produces for a card with `total` records; null for non-text values. */
function longestText(setting: FieldSetting, total: number): number | null {
    if (setting.kind === "generated") return null;
    if (setting.kind === "pattern") return setting.pattern.replaceAll(PATTERN_NUMBER, String(total)).length;
    return typeof setting.value === "string" ? setting.value.length : null;
}

/** A card for an existing record needs a column of the table and a value that fits it; nothing else is written for it. */
function existingIssues(node: PlanNode, detail: TableDetail, existing: ExistingRecord): Issue[] {
    const issue = (code: IssueCode, column: string | null = null): Issue[] => [{ nodeId: node.id, code, column }];
    if (existing.column === null || existing.value === null) return issue("existing-incomplete");
    const column = detail.columns.find((c) => c.logicalName === existing.column);
    if (!column) return issue("unknown-column", existing.column);
    return canFindBy(column) && fitsColumn(column, { kind: "fixed", value: existing.value }) ? [] : issue("invalid-value", existing.column);
}

function nodeIssues(scenario: Scenario, node: PlanNode, detail: TableDetail, total: number): Issue[] {
    if (node.existing) return existingIssues(node, detail, node.existing);
    const issues: Issue[] = [];
    const issue = (code: IssueCode, column: string | null = null) => issues.push({ nodeId: node.id, code, column });
    const prefix = prefixColumn(detail);

    if (total > MAX_RECORDS_PER_CARD) issue("too-many-records");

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
    else if (status && !statusPath(detail, status)) issue("status-unreachable");

    const bound = scenario.edges.filter((e) => e.from === node.id);
    for (const edge of bound) {
        const lookup = detail.lookups.find((l) => l.column === edge.column);
        if (!lookup) issue("unknown-lookup", edge.column);
        else if (!lookup.targets.some((t) => t.table === edge.targetTable)) issue("lookup-target", edge.column);
    }
    for (const lookup of detail.lookups) {
        if (isLookupRequired(lookup) && !bound.some((e) => e.column === lookup.column)) issue("required-lookup", lookup.column);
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
