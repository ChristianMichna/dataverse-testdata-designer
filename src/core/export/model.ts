/**
 * The plan as a script, before any language: which records to create in which order, with the values a run would
 * write, the lookups that point at earlier records, the status steps after the create and the many-to-many links.
 * Language files only turn this into text. Values that depend on the moment the code runs (the run prefix, the id or name of a
 * record created earlier) are tokens inside strings, see tokens.ts.
 */
import { previewRun } from "../generate";
import type { TableDetail } from "../metadata";
import {
    buildPlan,
    createsInvoice,
    INITIAL_STATE,
    maxLengthOf,
    prefixColumn,
    runPrefix,
    validateScenario,
    type PlanAssociation,
    type PlanNode,
    type Scenario,
} from "../plan";
import { existingCardsInUse, recordsUrl } from "../run/existing";
import { lookupBinding, statusOnCreate, webApiValues } from "../run/requestBody";
import { statusSteps } from "../run/statusSteps";
import { variableNames } from "./names";
import { token } from "./tokens";

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** A request after a record is created, for every record of its card. */
export type Step = { kind: "update"; entitySet: string; values: Record<string, Json> } | { kind: "post"; path: string; body: Record<string, Json> };

export interface ExportCard {
    /** The name the records of the card go by in the code. */
    variable: string;
    entitySet: string;
    /** One body per record, in the order of the records of the card. */
    rows: Array<Record<string, Json>>;
    steps: Step[];
}

/** A card for records that exist already: found before anything is created. */
interface ExportExisting {
    variable: string;
    url: string;
    idColumn: string;
    size: number;
}

export interface ExportLink {
    relationship: string;
    from: { variable: string; entitySet: string; existing: boolean };
    to: { variable: string; entitySet: string; existing: boolean };
    mode: PlanAssociation["mode"];
}

export interface ExportModel {
    existing: ExportExisting[];
    cards: ExportCard[];
    links: ExportLink[];
    totalRecords: number;
    /** An order that is invoiced creates an invoice the code does not know, so its cleanup cannot delete it. */
    createsInvoices: boolean;
}

/** The longest a close activity's subject can be. */
const SUBJECT_LENGTH = 200;

/** The plan cannot be written as code because a run would refuse it, or because the metadata of a table is missing. */
export class NotRunnableError extends Error {}

export function buildModel(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>, options: { seed: number; now: Date }): ExportModel {
    const missing = scenario.nodes.find((n) => !(n.table in tables));
    if (missing) throw new NotRunnableError(`The metadata of ${missing.table} is not loaded.`);
    if (validateScenario(scenario, tables, []).length > 0)
        throw new NotRunnableError("The plan has problems that stop a run, so it cannot be written as code either.");
    const { runId, records } = previewRun(scenario, tables, options);
    const names = variableNames(scenario.nodes);
    const nodes = new Map(scenario.nodes.map((n) => [n.id, n]));
    const detailOf = (node: PlanNode) => tables[node.table] as TableDetail;
    const prefix = runPrefix(runId);

    const cards = buildPlan(scenario)
        .flat()
        .map((step): ExportCard => {
            const node = nodes.get(step.nodeId) as PlanNode;
            const detail = detailOf(node);
            const nameColumn = prefixColumn(detail);
            const rows = records
                .filter((r) => r.nodeId === node.id)
                .map((record) => {
                    const row: Record<string, Json> = {};
                    for (const [name, value] of Object.entries(webApiValues(record.values, detail))) {
                        row[name] = name === nameColumn && typeof value === "string" ? token.prefix + value.slice(prefix.length) : (value as Json);
                    }
                    for (const [column, link] of Object.entries(record.links)) {
                        const { property, entitySet } = lookupBinding(scenario, tables, node, column);
                        row[property] = `/${entitySet}(${token.ref(names.get(link.nodeId) as string, link.number - 1)})`;
                    }
                    return { ...row, ...statusOnCreate(node) };
                });
            return { variable: names.get(node.id) as string, entitySet: detail.table.entitySetName, rows, steps: stepsOf(node, detail, nameColumn) };
        });

    const existing = existingCardsInUse(scenario).map((node): ExportExisting => {
        const detail = detailOf(node);
        const size = node.existing?.pool?.size ?? 1;
        const { column, value } = node.existing as { column: string; value: string | number | boolean };
        return {
            variable: names.get(node.id) as string,
            url: recordsUrl(detail.table.entitySetName, [detail.table.primaryIdColumn], column, value, size),
            idColumn: detail.table.primaryIdColumn,
            size,
        };
    });

    const end = (nodeId: string) => {
        const node = nodes.get(nodeId) as PlanNode;
        return { variable: names.get(nodeId) as string, entitySet: detailOf(node).table.entitySetName, existing: node.existing !== undefined };
    };
    const links = (scenario.associations ?? []).map((a): ExportLink => ({ relationship: a.relationship, from: end(a.from), to: end(a.to), mode: a.mode }));

    return {
        existing,
        cards,
        links,
        totalRecords: records.length,
        createsInvoices: scenario.nodes.some((n) => createsInvoice(n.table, n.status)),
    };
}

/** The requests that take a created record to the card's status, written for the record in the loop. */
function stepsOf(node: PlanNode, detail: TableDetail, nameColumn: string | null): Step[] {
    if (!node.status || node.status.state === INITIAL_STATE) return [];
    const { entitySetName: entitySet } = detail.table;
    // The close activity of a message is named after the record, so it carries the run prefix. A long name is cut like a run cuts it.
    const nameInfo = detail.columns.find((c) => c.logicalName === nameColumn);
    const capped = nameInfo !== undefined && (maxLengthOf(nameInfo) ?? Infinity) > SUBJECT_LENGTH;
    const subject = nameColumn === null ? token.prefix : token.subject(nameColumn, capped);
    return statusSteps({ detail, id: token.id, status: node.status, subject }).map((step): Step => {
        if (step.kind === "update") return { kind: "update", entitySet, values: step.values };
        const { name, bound, parameters } = step.action;
        const path = bound ? `${entitySet}(${token.id})/Microsoft.Dynamics.CRM.${name}` : name;
        return { kind: "post", path, body: parameters as Record<string, Json> };
    });
}
