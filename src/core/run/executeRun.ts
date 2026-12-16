/**
 * Runs a plan against Dataverse. The records come from previewRun, so a run creates exactly
 * what the data preview shows. Records are created level by level, parents first; within a
 * level a few requests run side by side. A record whose parent failed is skipped, and an
 * abort stops new requests while the ones in flight finish.
 */
import { previewRun, type GeneratedValue, type PreviewRecord } from "../generate";
import type { ColumnInfo, TableDetail } from "../metadata";
import { buildPlan, prefixColumn, runPrefix, type PlanNode, type Scenario } from "../plan";
import type { DataverseWriter } from "../ports";
import { statusSteps } from "./statusSteps";

interface RecordRef {
    nodeId: string;
    /** 1-based number of the record within its card. */
    number: number;
}

export type CreatedEvent = RecordRef & { outcome: "created"; id: string };

/**
 * What happened to one record. A failed record has an id when it was created and only its
 * status steps failed; it stays in Dataverse and the records pointing to it are still created.
 */
export type FailureEvent = (RecordRef & { outcome: "failed"; message: string; id?: string }) | (RecordRef & { outcome: "skipped" });

export type RunEvent = CreatedEvent | FailureEvent;

export interface RunResult {
    runId: string;
    created: number;
    failed: number;
    skipped: number;
    aborted: boolean;
}

export interface RunOptions {
    seed: number;
    now: Date;
    signal?: AbortSignal;
    onEvent?: (event: RunEvent) => void;
}

/** Requests in flight at once: fast enough for test data, gentle on the service protection limits. */
const PARALLEL_REQUESTS = 4;
/** The state every new record starts in (Active or Open). Other states need an update or an action after the create. */
const INITIAL_STATE = 0;

/** Close activities' subject holds 200 characters; the record's name may be longer. */
const SUBJECT_LENGTH = 200;

const keyOf = (ref: { nodeId: string; number: number }) => `${ref.nodeId}#${String(ref.number)}`;

/** Runs `work` for the items with at most `limit` running at once, and starts none once the signal is aborted. */
async function inParallel<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>, signal?: AbortSignal) {
    let next = 0;
    const worker = async () => {
        while (next < items.length && !signal?.aborted) await work(items[next++] as T);
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * A value as the Web API expects it. Columns with the DateOnly behaviour are Edm.Date ("2026-12-16");
 * every other date column is Edm.DateTimeOffset, so dates become midnight UTC and date-times
 * ("2026-12-16T10:30", the UTC time the preview shows) get seconds and a zone.
 */
function webApiValue(column: ColumnInfo | undefined, value: GeneratedValue): unknown {
    if (column?.type !== "datetime" || column.behavior === "DateOnly" || typeof value !== "string") return value;
    return column.dateOnly ? `${value}T00:00:00Z` : `${value}:00Z`;
}

function webApiValues(values: PreviewRecord["values"], detail: TableDetail): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
            name,
            webApiValue(
                detail.columns.find((c) => c.logicalName === name),
                value,
            ),
        ]),
    );
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function executeRun(
    scenario: Scenario,
    tables: Readonly<Record<string, TableDetail>>,
    writer: DataverseWriter,
    options: RunOptions,
): Promise<RunResult> {
    const { runId, records } = previewRun(scenario, tables, options);
    const nodes = new Map(scenario.nodes.map((n) => [n.id, n]));
    const ids = new Map<string, string>();
    const result: RunResult = { runId, created: 0, failed: 0, skipped: 0, aborted: false };

    /** `<navigation property>@odata.bind` for each lookup, or null when a parent record is missing. */
    function bindings(node: PlanNode, record: PreviewRecord): Record<string, string> | null {
        const out: Record<string, string> = {};
        for (const [column, link] of Object.entries(record.links)) {
            const parentId = ids.get(keyOf(link));
            if (!parentId) return null;
            const edge = scenario.edges.find((e) => e.from === node.id && e.column === column);
            const target = tables[node.table]?.lookups.find((l) => l.column === column)?.targets.find((t) => t.table === edge?.targetTable);
            const entitySet = edge && tables[edge.targetTable]?.table.entitySetName;
            if (!target || !entitySet) throw new Error(`No navigation property for ${node.table}.${column}.`);
            out[`${target.navigationProperty}@odata.bind`] = `/${entitySet}(${parentId})`;
        }
        return out;
    }

    async function createRecord(record: PreviewRecord): Promise<RunEvent> {
        const ref = { nodeId: record.nodeId, number: record.number };
        // previewRun only returns records of cards whose node and metadata exist.
        const node = nodes.get(record.nodeId) as PlanNode;
        const detail = tables[node.table] as TableDetail;
        let id: string | undefined;
        try {
            const links = bindings(node, record);
            if (!links) return { ...ref, outcome: "skipped" };
            const status = node.status;
            const statusOnCreate = status?.state === INITIAL_STATE ? { statuscode: status.reason } : {};
            id = await writer.create(node.table, { ...webApiValues(record.values, detail), ...links, ...statusOnCreate });
            ids.set(keyOf(ref), id);
            if (status && status.state !== INITIAL_STATE) {
                const prefix = prefixColumn(detail);
                const subject = (prefix ? String(record.values[prefix]) : runPrefix(runId)).slice(0, SUBJECT_LENGTH);
                const entitySet = detail.table.entitySetName;
                for (const step of statusSteps({ table: node.table, entitySet, id, status, subject })) {
                    if (step.kind === "update") await writer.update(node.table, id, step.values);
                    else await writer.execute(step.action);
                }
            }
            return { ...ref, outcome: "created", id };
        } catch (error) {
            return { ...ref, outcome: "failed", id, message: messageOf(error) };
        }
    }

    const levelOf = new Map(buildPlan(scenario).flatMap((level, index) => level.map((step) => [step.nodeId, index] as const)));
    const levels: PreviewRecord[][] = [];
    for (const record of records) (levels[levelOf.get(record.nodeId) ?? 0] ??= []).push(record);

    for (const level of levels) {
        await inParallel(
            level,
            PARALLEL_REQUESTS,
            async (record) => {
                const event = await createRecord(record);
                result[event.outcome]++;
                options.onEvent?.(event);
            },
            options.signal,
        );
    }
    result.aborted = options.signal?.aborted ?? false;
    return result;
}
