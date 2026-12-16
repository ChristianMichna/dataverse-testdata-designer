/**
 * Cleanup queries for D365 bulk-delete jobs: one FetchXML per table that finds the records of a
 * run (or of every run) by the prefix in the table's prefix column. The tool itself never deletes.
 */
import type { TableDetail } from "../metadata";
import { prefixColumn, runPrefix } from "./identifier";
import type { Scenario } from "./model";
import { buildPlan } from "./planner";

interface CleanupQuery {
    table: string;
    /** The column holding the prefix. */
    column: string;
    fetchXml: string;
}

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/**
 * Queries in delete order: tables of later plan levels first, so records that point to others go
 * before the records they point to. A table on several levels is deleted at its latest level.
 * runId null matches the records of every run.
 */
export function cleanupQueries(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>, runId: string | null): CleanupQuery[] {
    const tablesInOrder = [
        ...new Set(
            buildPlan(scenario)
                .reverse()
                .flatMap((level) => level.map((step) => step.table)),
        ),
    ];
    const value = escapeXml(`${runId ? runPrefix(runId) : "TDG-"}%`);
    return tablesInOrder.flatMap((table) => {
        const detail = tables[table];
        const column = detail && prefixColumn(detail);
        if (!detail || !column) return [];
        const idColumn = detail.table.primaryIdColumn;
        const fetchXml =
            `<fetch><entity name="${escapeXml(table)}"><attribute name="${escapeXml(idColumn)}" />` +
            `<filter><condition attribute="${escapeXml(column)}" operator="like" value="${value}" /></filter></entity></fetch>`;
        return [{ table, column, fetchXml }];
    });
}
