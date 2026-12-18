/**
 * What a run will cost, worked out before it starts from the plan alone: requests, time, the share of Dataverse's
 * service protection allowance and storage. It mirrors how `executeRun` sends (records of one table and level go
 * together, at most BATCH_SIZE to a request on a host with batches) but guesses the rest, so every number is "about".
 *
 * Simplifications: status steps are counted per card, so two cards of one table and level with the same status count a little
 * high; time assumes four requests always run side by side, so a run of one small request is shorter than the real round trip.
 */
import type { TableDetail } from "../metadata";
import { associationCount, buildPlan, INITIAL_STATE, totalRecords, type Scenario } from "../plan";
import { BATCH_SIZE, PARALLEL_REQUESTS } from "./batching";
import { existingCardsInUse } from "./existing";
import { statusSteps } from "./statusSteps";

/** Requests a user may send to one environment in five minutes (Dataverse service protection). */
export const REQUESTS_PER_WINDOW = 6000;
const WINDOW_SECONDS = 300;
/** Guess for a round trip through the host to Dataverse, without plug-ins, and for the extra time each record in a request takes. */
const REQUEST_MS = 250;
const RECORD_MS = 20;
/** Guess for the database capacity of one row of test data. Attachments, notes with files and images count extra. */
const ROW_BYTES = 2048;

export interface RunEstimate {
    /** Records the run creates. */
    records: number;
    requests: {
        /** Looking up the records that cards for existing records stand for. */
        reads: number;
        creates: number;
        /** Updates and messages that take created records to their target status. */
        statusSteps: number;
        /** Many-to-many links, one request each. */
        links: number;
        total: number;
    };
    /** About how long the writes take, without plug-ins or flows on the tables. */
    seconds: number;
    /** The busiest five minutes of the run as a share of the allowance: 0.5 is half of it. At most four requests are in flight, so it stays below 1. */
    limitShare: number;
    storageBytes: number;
}

/** `batches` is whether the host can create and update many records in one request. */
export function estimateRun(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>, { batches }: { batches: boolean }): RunEstimate {
    const batchSize = batches ? BATCH_SIZE : 1;
    let writeMs = 0;
    /** Sends `records` records `size` to a request; the number of requests. */
    const write = (records: number, size: number): number => {
        const requests = Math.ceil(records / size);
        writeMs += requests * REQUEST_MS + records * RECORD_MS;
        return requests;
    };

    const reads = existingCardsInUse(scenario).length;
    let creates = 0;
    let statusRequests = 0;
    for (const level of buildPlan(scenario)) {
        const byTable = new Map<string, number>();
        for (const step of level) byTable.set(step.table, (byTable.get(step.table) ?? 0) + step.total);
        for (const records of byTable.values()) creates += write(records, batchSize);
        for (const step of level) {
            const node = scenario.nodes.find((n) => n.id === step.nodeId);
            const detail = tables[step.table];
            if (!node?.status || node.status.state === INITIAL_STATE || !detail) continue;
            for (const part of statusSteps({ detail, id: "", status: node.status, subject: "" })) {
                // An update goes with the batch of its records; a message is one request per record.
                statusRequests += write(step.total, part.kind === "update" ? batchSize : 1);
            }
        }
    }
    let links = 0;
    for (const association of scenario.associations ?? []) links += write(associationCount(scenario, association), 1);

    const total = reads + creates + statusRequests + links;
    const seconds = reads * (REQUEST_MS / 1000) + writeMs / 1000 / PARALLEL_REQUESTS;
    // Faster than five minutes: all requests land in one window. Slower: the busiest window holds its share.
    const busiest = seconds <= WINDOW_SECONDS ? total : (total * WINDOW_SECONDS) / seconds;
    const records = totalRecords(scenario);
    return {
        records,
        requests: { reads, creates, statusSteps: statusRequests, links, total },
        seconds,
        limitShare: busiest / REQUESTS_PER_WINDOW,
        storageBytes: records * ROW_BYTES,
    };
}
