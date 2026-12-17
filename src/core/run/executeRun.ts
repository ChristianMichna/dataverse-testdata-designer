/**
 * Runs a plan against Dataverse. The records come from previewRun, so a run creates exactly
 * what the data preview shows. Records are created level by level, parents first; within a
 * level a few requests run side by side. A record whose parent failed is skipped, and an
 * abort stops new requests while the ones in flight finish.
 */
import { previewRun, type GeneratedValue, type PreviewRecord } from "../generate";
import type { ColumnInfo, TableDetail } from "../metadata";
import { buildPlan, INITIAL_STATE, prefixColumn, runPrefix, type PlanNode, type Scenario, type TargetStatus } from "../plan";
import type { ActionRequest, DataverseClient, DataverseWriter } from "../ports";
import { BATCH_SIZE, batchOrSingles, inGroups, inParallel, PARALLEL_REQUESTS, type GivenUp, type Outcome } from "./batching";
import { resolveExistingRecords } from "./existing";
import { statusSteps, type StatusStep } from "./statusSteps";

interface RecordRef {
    nodeId: string;
    /** 1-based number of the record within its card. */
    number: number;
    /** The record's name with the run prefix, as written to its prefix column; null when the table has none. */
    name: string | null;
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
    /** Looks up the records that cards for existing records stand for; without it such a plan cannot run. */
    client?: DataverseClient;
    seed: number;
    now: Date;
    signal?: AbortSignal;
    onEvent?: (event: RunEvent) => void;
}

/** Close activities' subject holds 200 characters; the record's name may be longer. */
const SUBJECT_LENGTH = 200;

const keyOf = (ref: { nodeId: string; number: number }) => `${ref.nodeId}#${String(ref.number)}`;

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

    // Existing records first: when one is missing nothing is created, so a typo costs no cleanup.
    if (options.signal?.aborted) return { ...result, aborted: true };
    const existing = await resolveExistingRecords(scenario, tables, options.client);
    for (const { nodeId, message } of existing.unresolved) {
        result.failed++;
        options.onEvent?.({ nodeId, number: 1, name: null, outcome: "failed", message });
    }
    if (existing.unresolved.length > 0) return result;
    for (const [nodeId, id] of existing.ids) ids.set(keyOf({ nodeId, number: 1 }), id);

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

    const givenUp: GivenUp = new Set();
    const { createMany, updateMany } = writer;

    /** A record ready to be sent: the body of its create request, and the status steps to run after it. */
    interface Item {
        record: PreviewRecord;
        node: PlanNode;
        detail: TableDetail;
        ref: RecordRef;
        body: Record<string, unknown>;
    }

    /** The item for a record, or the event that ends it before anything is sent (a parent failed, or no way to bind it). */
    function prepare(record: PreviewRecord): { item: Item } | { event: RunEvent } {
        // previewRun only returns records of cards whose node and metadata exist.
        const node = nodes.get(record.nodeId) as PlanNode;
        const detail = tables[node.table] as TableDetail;
        const prefix = prefixColumn(detail);
        const ref = { nodeId: record.nodeId, number: record.number, name: prefix ? String(record.values[prefix]) : null };
        try {
            const links = bindings(node, record);
            if (!links) return { event: { ...ref, outcome: "skipped" } };
            const status = node.status;
            const statusOnCreate = status?.state === INITIAL_STATE ? { statuscode: status.reason } : {};
            return { item: { record, node, detail, ref, body: { ...webApiValues(record.values, detail), ...links, ...statusOnCreate } } };
        } catch (error) {
            return { event: { ...ref, outcome: "failed", message: messageOf(error) } };
        }
    }

    /** Moves the created records to their target status; returns the message for each record whose steps failed. */
    async function moveToStatus(created: ReadonlyArray<{ item: Item; id: string }>): Promise<Map<string, string>> {
        const failures = new Map<string, string>();
        const walking = created
            .filter(({ item }) => item.node.status && item.node.status.state !== INITIAL_STATE)
            .map(({ item, id }) => {
                const { detail, node, record } = item;
                const prefix = prefixColumn(detail);
                const subject = (prefix ? String(record.values[prefix]) : runPrefix(runId)).slice(0, SUBJECT_LENGTH);
                return { id, item, steps: statusSteps({ detail, id, status: node.status as TargetStatus, subject }) };
            });
        for (let index = 0; ; index++) {
            const due = walking.filter((w) => !failures.has(w.id) && w.steps[index]);
            if (due.length === 0) return failures;
            const updates = new Map<string, typeof due>();
            const actions: Array<{ id: string; action: ActionRequest }> = [];
            for (const w of due) {
                const step = w.steps[index] as StatusStep;
                if (step.kind === "action") actions.push({ id: w.id, action: step.action });
                else {
                    const key = JSON.stringify(step.values);
                    const group = updates.get(key) ?? [];
                    group.push(w);
                    updates.set(key, group);
                }
            }
            const settle = <T>(outcomes: Array<Outcome<T>>, ids: string[]) =>
                outcomes.forEach((outcome, i) => {
                    if (!outcome.ok) failures.set(ids[i] as string, outcome.message);
                });
            for (const group of updates.values()) {
                const first = group[0] as (typeof due)[number];
                const { logicalName: table, primaryIdColumn } = first.item.detail.table;
                const { values } = first.steps[index] as Extract<StatusStep, { kind: "update" }>;
                const outcomes = await batchOrSingles(group, {
                    key: `update:${table}`,
                    givenUp,
                    batch:
                        updateMany &&
                        (async (items) => {
                            await updateMany(
                                table,
                                items.map((w) => ({ [primaryIdColumn]: w.id, ...values })),
                            );
                            return items.map(() => undefined);
                        }),
                    single: (w) => writer.update(table, w.id, values),
                });
                settle(
                    outcomes,
                    group.map((w) => w.id),
                );
            }
            const outcomes = await batchOrSingles(actions, { key: "action", givenUp, single: ({ action }) => writer.execute(action) });
            settle(
                outcomes,
                actions.map((a) => a.id),
            );
        }
    }

    /** Creates the records of one table together, moves them to their status, and tells what happened to each. */
    async function createGroup(records: PreviewRecord[]): Promise<RunEvent[]> {
        const prepared = records.map(prepare);
        const items = prepared.flatMap((p) => ("item" in p ? [p.item] : []));
        const table = items[0]?.node.table ?? "";
        const outcomes = await batchOrSingles(items, {
            key: `create:${table}`,
            givenUp,
            batch:
                createMany &&
                ((group) =>
                    createMany(
                        table,
                        group.map((i) => i.body),
                    )),
            single: (item) => writer.create(table, item.body),
        });
        const created: Array<{ item: Item; id: string }> = [];
        const failed = new Map<Item, string>();
        items.forEach((item, i) => {
            const outcome = outcomes[i] as Outcome<string>;
            if (outcome.ok) {
                ids.set(keyOf(item.ref), outcome.value);
                created.push({ item, id: outcome.value });
            } else failed.set(item, outcome.message);
        });
        const statusFailures = await moveToStatus(created);
        const idOf = new Map(created.map(({ item, id }) => [item, id]));
        return prepared.map((p): RunEvent => {
            if ("event" in p) return p.event;
            const id = idOf.get(p.item);
            if (id === undefined) return { ...p.item.ref, outcome: "failed", message: failed.get(p.item) ?? "" };
            const message = statusFailures.get(id);
            return message === undefined ? { ...p.item.ref, outcome: "created", id } : { ...p.item.ref, outcome: "failed", id, message };
        });
    }

    const levelOf = new Map(buildPlan(scenario).flatMap((level, index) => level.map((step) => [step.nodeId, index] as const)));
    const levels: PreviewRecord[][] = [];
    for (const record of records) (levels[levelOf.get(record.nodeId) ?? 0] ??= []).push(record);

    for (const level of levels) {
        // Records of one table go together, at most BATCH_SIZE to a request (one to a request on a host without batches).
        const byTable = new Map<string, PreviewRecord[]>();
        for (const record of level) {
            const table = (nodes.get(record.nodeId) as PlanNode).table;
            const group = byTable.get(table) ?? [];
            group.push(record);
            byTable.set(table, group);
        }
        const groups = [...byTable.values()].flatMap((group) => inGroups(group, createMany ? BATCH_SIZE : 1));
        await inParallel(
            groups,
            PARALLEL_REQUESTS,
            async (group) => {
                for (const event of await createGroup(group)) {
                    result[event.outcome]++;
                    options.onEvent?.(event);
                }
            },
            options.signal,
        );
    }
    result.aborted = options.signal?.aborted ?? false;
    return result;
}
