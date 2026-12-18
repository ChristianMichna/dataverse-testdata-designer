/**
 * Runs a plan against Dataverse. The records come from previewRun, so a run creates exactly
 * what the data preview shows. Records are created level by level, parents first; within a
 * level the records of one table go together, up to 100 to a request on a host that can (see
 * batching), a few requests side by side. A record whose parent failed is skipped. Events come
 * per group, once the group and its status steps are done, so progress advances in steps of up to 100.
 *
 * An abort stops new requests while the ones in flight finish. A group that was started is reported
 * completely: its records that were not sent are failed with a message saying so. Groups that were
 * never started report nothing, so after an abort created + failed + skipped is less than the plan's total.
 */
import { previewRun, type GeneratedValue, type PreviewRecord } from "../generate";
import type { ColumnInfo, TableDetail } from "../metadata";
import { associationPairs, buildPlan, INITIAL_STATE, prefixColumn, runPrefix, type PlanAssociation, type PlanNode, type Scenario } from "../plan";
import { messageOf } from "../errors";
import type { DataverseClient, DataverseWriter, RequestHeaders } from "../ports";
import { BATCH_SIZE, batchOrSingles, inGroups, inParallel, PARALLEL_REQUESTS, type GivenUp, type Outcome } from "./batching";
import { moveToStatus } from "./moveToStatus";
import { resolveExistingRecords } from "./existing";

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
export type FailureEvent =
    (RecordRef & { outcome: "failed"; message: string; id?: string; link?: LinkRef }) | (RecordRef & { outcome: "skipped"; link?: LinkRef });

/** The record a failed link was meant to reach, and the relationship it goes through; `message` is the reason Dataverse gave. */
interface LinkRef {
    relationship: string;
    otherNodeId: string;
    otherNumber: number;
}

export type RunEvent = CreatedEvent | FailureEvent;

export interface RunResult {
    runId: string;
    created: number;
    /** Pairs of records linked through many-to-many relationships. */
    associated: number;
    failed: number;
    skipped: number;
    aborted: boolean;
}

/**
 * What an earlier part of the same run already did, to continue it: `done` are records that are created and have their
 * status (key `<node>#<number>` to id), `statusOnly` are records that were created but whose status steps failed.
 */
export interface ResumeState {
    done: ReadonlyMap<string, string>;
    statusOnly: ReadonlyMap<string, string>;
}

/** What a continued run needs from the events of the part before it. */
export function resumeStateOf(created: readonly CreatedEvent[], failures: readonly FailureEvent[]): ResumeState {
    const failedWithId = failures.flatMap((f) => (f.outcome === "failed" && f.id && !f.link ? [[keyOf(f), f.id] as const] : []));
    return { done: new Map(created.map((e) => [keyOf(e), e.id])), statusOnly: new Map(failedWithId) };
}

export interface RunOptions {
    /** Looks up the records that cards for existing records stand for; without it such a plan cannot run. */
    client?: DataverseClient;
    /** Sent with every create, update and action request of the run. */
    headers?: RequestHeaders;
    seed: number;
    now: Date;
    signal?: AbortSignal;
    onEvent?: (event: RunEvent) => void;
    /** Continues a run that was aborted or had failures: creates only what is missing, with the same seed and time as before. */
    resume?: ResumeState;
    /** The pairs of records linked so far (`<link>|<from>|<to>`): a pair in it is not linked again, a pair that is made is added. */
    linked?: Set<string>;
}

/** Failed links after which the rest of an association is not tried: a host that cannot link at all would otherwise fail every pair. */
const MAX_LINK_FAILURES = 10;

/** Close activities' subject holds 200 characters; the record's name may be longer. */
const SUBJECT_LENGTH = 200;

const pairKey = (association: PlanAssociation, pair: { from: number; to: number }) => `${association.id}|${String(pair.from)}|${String(pair.to)}`;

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

export async function executeRun(
    scenario: Scenario,
    tables: Readonly<Record<string, TableDetail>>,
    writer: DataverseWriter,
    options: RunOptions,
): Promise<RunResult> {
    const { runId, records } = previewRun(scenario, tables, options);
    const nodes = new Map(scenario.nodes.map((n) => [n.id, n]));
    const ids = new Map<string, string>();
    const result: RunResult = { runId, created: 0, associated: 0, failed: 0, skipped: 0, aborted: false };

    // Existing records first: when one is missing nothing is created, so a typo costs no cleanup.
    if (options.signal?.aborted) return { ...result, aborted: true };
    const existing = await resolveExistingRecords(scenario, tables, options.client);
    for (const { nodeId, message } of existing.unresolved) {
        result.failed++;
        options.onEvent?.({ nodeId, number: 1, name: null, outcome: "failed", message });
    }
    if (existing.unresolved.length > 0) return result;
    // A pool of N records is N numbered records; with fewer found than asked for, the found ones are used again in turn.
    for (const [nodeId, found] of existing.ids) {
        const size = scenario.nodes.find((n) => n.id === nodeId)?.existing?.pool?.size ?? 1;
        for (let number = 1; number <= size; number++) {
            const id = found[(number - 1) % found.length];
            if (id !== undefined) ids.set(keyOf({ nodeId, number }), id);
        }
    }
    // The records of an earlier part of this run: their ids are what the records still to create point to.
    const resume = options.resume ?? { done: new Map<string, string>(), statusOnly: new Map<string, string>() };
    for (const [key, id] of [...resume.done, ...resume.statusOnly]) ids.set(key, id);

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
    const { createMany } = writer;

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

    /** Creates records of one table together, moves them to their status, and tells what happened to each, in the order of `records`. */
    async function createGroup(table: string, records: PreviewRecord[]): Promise<RunEvent[]> {
        const prepared = records.map(prepare);
        const items = prepared.flatMap((p) => ("item" in p ? [p.item] : []));
        // A record that is created already (only its status steps failed) is not sent again.
        const fresh = items.filter((item) => !resume.statusOnly.has(keyOf(item.ref)));
        const freshOutcomes = await batchOrSingles(fresh, {
            key: `create:${table}`,
            givenUp,
            signal: options.signal,
            batch:
                createMany &&
                ((group) =>
                    createMany(
                        table,
                        group.map((i) => i.body),
                        options.headers,
                    )),
            single: (item) => writer.create(table, item.body, options.headers),
        });
        const created: Array<{ item: Item; id: string }> = [];
        const outcomeOf = new Map<Item, Outcome<string>>();
        fresh.forEach((item, i) => outcomeOf.set(item, freshOutcomes[i] as Outcome<string>));
        for (const item of items) {
            const known = resume.statusOnly.get(keyOf(item.ref));
            if (known !== undefined) outcomeOf.set(item, { ok: true, value: known });
            const outcome = outcomeOf.get(item) as Outcome<string>;
            if (!outcome.ok) continue;
            ids.set(keyOf(item.ref), outcome.value);
            created.push({ item, id: outcome.value });
        }
        const statusTargets = created.flatMap(({ item, id }) => {
            const { detail, node, record } = item;
            if (!node.status || node.status.state === INITIAL_STATE) return [];
            const prefix = prefixColumn(detail);
            const subject = (prefix ? String(record.values[prefix]) : runPrefix(runId)).slice(0, SUBJECT_LENGTH);
            return [{ detail, id, status: node.status, subject }];
        });
        const statusFailures = await moveToStatus(writer, givenUp, statusTargets, { signal: options.signal, headers: options.headers });
        return prepared.map((p): RunEvent => {
            if ("event" in p) return p.event;
            const outcome = outcomeOf.get(p.item) as Outcome<string>;
            if (!outcome.ok) return { ...p.item.ref, outcome: "failed", message: outcome.message };
            const message = statusFailures.get(outcome.value);
            return message === undefined
                ? { ...p.item.ref, outcome: "created", id: outcome.value }
                : { ...p.item.ref, outcome: "failed", id: outcome.value, message };
        });
    }

    const levelOf = new Map(buildPlan(scenario).flatMap((level, index) => level.map((step) => [step.nodeId, index] as const)));
    const levels: PreviewRecord[][] = [];
    for (const record of records) (levels[levelOf.get(record.nodeId) ?? 0] ??= []).push(record);

    for (const level of levels) {
        // Records of one table go together, at most BATCH_SIZE to a request (one to a request on a host without batches).
        const byTable = new Map<string, PreviewRecord[]>();
        for (const record of level) {
            if (resume.done.has(keyOf(record))) continue;
            const table = (nodes.get(record.nodeId) as PlanNode).table;
            const group = byTable.get(table) ?? [];
            group.push(record);
            byTable.set(table, group);
        }
        const groups = [...byTable].flatMap(([table, group]) => inGroups(group, createMany ? BATCH_SIZE : 1).map((records) => ({ table, records })));
        await inParallel(
            groups,
            PARALLEL_REQUESTS,
            async ({ table, records }) => {
                for (const event of await createGroup(table, records)) {
                    result[event.outcome]++;
                    options.onEvent?.(event);
                }
            },
            options.signal,
        );
    }

    /** Links the pairs of one association; a pair whose records were not both created is left out, and a refused link is a failure of the `from` record. */
    async function link(association: PlanAssociation) {
        const from = nodes.get(association.from);
        const to = nodes.get(association.to);
        // The plan is validated before it runs, so both ends exist; a plan that bypassed that has nothing to link.
        if (!from || !to) return;
        const prefix = prefixColumn(tables[from.table] as TableDetail);
        const nameOf = (number: number) => {
            const record = prefix ? records.find((r) => r.nodeId === from.id && r.number === number) : undefined;
            return record && prefix ? String(record.values[prefix]) : null;
        };
        const linkRef = (otherNumber: number): LinkRef => ({ relationship: association.relationship, otherNodeId: to.id, otherNumber });
        const pairs = associationPairs(scenario, association);
        let failures = 0;
        let gaveUp = false;
        await inParallel(
            pairs,
            PARALLEL_REQUESTS,
            async (pair) => {
                const [id, otherId] = [ids.get(keyOf({ nodeId: from.id, number: pair.from })), ids.get(keyOf({ nodeId: to.id, number: pair.to }))];
                if (!id || !otherId) return;
                if (options.linked?.has(pairKey(association, pair))) return;
                if (failures >= MAX_LINK_FAILURES) {
                    result.skipped++;
                    // One entry per relationship says why the rest was not tried; the count above has all of them.
                    if (!gaveUp) options.onEvent?.({ nodeId: from.id, number: pair.from, name: nameOf(pair.from), outcome: "skipped", link: linkRef(pair.to) });
                    gaveUp = true;
                    return;
                }
                try {
                    await writer.associate({ table: from.table, id, relationship: association.relationship, otherTable: to.table, otherId });
                    result.associated++;
                    options.linked?.add(pairKey(association, pair));
                } catch (error) {
                    failures++;
                    result.failed++;
                    options.onEvent?.({
                        nodeId: from.id,
                        number: pair.from,
                        name: nameOf(pair.from),
                        outcome: "failed",
                        message: messageOf(error),
                        link: linkRef(pair.to),
                    });
                }
            },
            options.signal,
        );
    }

    // Links come last: both ends of every pair exist by then.
    for (const association of scenario.associations ?? []) await link(association);
    result.aborted = options.signal?.aborted ?? false;
    return result;
}
