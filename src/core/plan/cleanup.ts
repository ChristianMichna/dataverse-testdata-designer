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

function query(table: string, idColumn: string, column: string, value: string): CleanupQuery {
    const fetchXml =
        `<fetch><entity name="${escapeXml(table)}"><attribute name="${escapeXml(idColumn)}" />` +
        `<filter><condition attribute="${escapeXml(column)}" operator="like" value="${escapeXml(value)}" /></filter></entity></fetch>`;
    return { table, column, fetchXml };
}

/**
 * An order run to Invoiced (see statusSteps) also creates an invoice named like the order. Invoices
 * point to their order, so they are deleted first. Standard table, platform behaviour.
 */
const INVOICED_ORDER = 4;
const createsInvoices = (scenario: Scenario) => scenario.nodes.some((n) => n.table === "salesorder" && n.status?.state === INVOICED_ORDER);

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
    const value = `${runId ? runPrefix(runId) : "TDG-"}%`;
    const invoices = createsInvoices(scenario) && !tablesInOrder.includes("invoice") ? [query("invoice", "invoiceid", "name", value)] : [];
    const planTables = tablesInOrder.flatMap((table) => {
        const detail = tables[table];
        const column = detail && prefixColumn(detail);
        return detail && column ? [query(table, detail.table.primaryIdColumn, column, value)] : [];
    });
    return [...invoices, ...planTables];
}
