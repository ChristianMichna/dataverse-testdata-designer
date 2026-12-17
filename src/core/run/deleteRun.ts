/**
 * Deleting the records a run created, one request per record, for the cleanup the user confirms in the cleanup tab.
 * Records that point to others go first (the later plan levels), so no lookup blocks a delete; what Dataverse refuses
 * is reported and the rest goes on. Invoices that an order created while it was invoiced are not known to the run:
 * the bulk-delete job finds them by their prefix.
 */
import { buildPlan, type Scenario } from "../plan";
import type { DataverseWriter } from "../ports";
import type { FailureEvent } from "./executeRun";

export interface CreatedRecord {
    nodeId: string;
    table: string;
    id: string;
}

export interface DeleteResult {
    deleted: number;
    /** The ids that are gone, so a second delete does not ask for them again. */
    deletedIds: string[];
    failed: Array<CreatedRecord & { message: string }>;
    aborted: boolean;
}

export interface DeleteOptions {
    signal?: AbortSignal;
    onProgress?: (deleted: number, failed: number) => void;
}

/** Requests in flight at once, like the run. */
const PARALLEL_DELETES = 4;

/**
 * The records a run left in the environment: the ones it created, and the ones whose status steps failed afterwards. The
 * table of each comes from the plan that ran, never from the plan on the canvas now.
 */
export function createdRecordsOf(scenario: Scenario, created: readonly { nodeId: string; id: string }[], failures: readonly FailureEvent[]): CreatedRecord[] {
    const tableOf = new Map(scenario.nodes.map((n) => [n.id, n.table]));
    const left = [...created, ...failures.flatMap((f) => (f.outcome === "failed" && f.id ? [{ nodeId: f.nodeId, id: f.id }] : []))];
    return left.flatMap(({ nodeId, id }) => {
        const table = tableOf.get(nodeId);
        return table ? [{ nodeId, table, id }] : [];
    });
}

export async function deleteCreatedRecords(
    scenario: Scenario,
    records: readonly CreatedRecord[],
    writer: DataverseWriter,
    options: DeleteOptions = {},
): Promise<DeleteResult> {
    const result: DeleteResult = { deleted: 0, deletedIds: [], failed: [], aborted: false };
    for (const level of buildPlan(scenario).reverse()) {
        const nodeIds = new Set(level.map((step) => step.nodeId));
        const queue = records.filter((r) => nodeIds.has(r.nodeId));
        const worker = async () => {
            for (let record = queue.shift(); record; record = queue.shift()) {
                if (options.signal?.aborted) {
                    result.aborted = true;
                    return;
                }
                try {
                    await writer.delete(record.table, record.id);
                    result.deleted++;
                    result.deletedIds.push(record.id);
                } catch (error) {
                    result.failed.push({ ...record, message: error instanceof Error ? error.message : String(error) });
                }
                options.onProgress?.(result.deleted, result.failed.length);
            }
        };
        await Promise.all(Array.from({ length: PARALLEL_DELETES }, worker));
        if (result.aborted) break;
    }
    return result;
}
