/**
 * Reading back what Dataverse worked out itself: the calculated and rollup columns of the records a run created. A run
 * only sends what the plan says, so these values show whether the business logic on the tables did what was expected.
 * Only the first records of each card are read (the others are alike), and a rollup can be recalculated first, because
 * Dataverse recalculates rollups in the background and a run that just ended has usually not been counted yet.
 */
import type { ColumnInfo, TableDetail } from "../metadata";
import type { Scenario } from "../plan";
import type { DataverseClient } from "../ports";
import type { CreatedEvent } from "./executeRun";

/** Records read per card; the number of requests stays small however large the run was. */
export const READ_BACK_RECORDS = 5;
/** Requests in flight at once, like the run. */
const PARALLEL_READS = 4;

export interface ReadBackColumn {
    logicalName: string;
    displayName: string;
    computed: "calculated" | "rollup";
}

interface ReadBackRecord {
    /** 1-based number of the record within its card. */
    number: number;
    id: string;
    /** The value of each column, null when Dataverse has none (yet). */
    values: Record<string, unknown>;
}

interface ReadBackCard {
    nodeId: string;
    table: string;
    columns: ReadBackColumn[];
    records: ReadBackRecord[];
    /** What the run created for the card; `records` holds only the first ones. */
    created: number;
}

/** A read that was refused. The reason is Dataverse's own wording; the sentence around it is the UI's. */
interface ReadBackProblem {
    nodeId: string;
    /** 1-based number of the record within its card. */
    number: number;
    step: "read" | "recalculate";
    /** The rollup column that could not be recalculated. */
    column?: string;
    reason: string;
}

export interface ReadBackResult {
    cards: ReadBackCard[];
    /** Reads that were refused; the other values are still there. */
    problems: ReadBackProblem[];
}

/** The calculated and rollup columns a table has (their helper columns, such as a rollup's base value, are left out). */
export function computedColumnsOf(detail: TableDetail): ReadBackColumn[] {
    return detail.columns.flatMap((c: ColumnInfo) =>
        c.computed && !c.attributeOf ? [{ logicalName: c.logicalName, displayName: c.displayName, computed: c.computed }] : [],
    );
}

/** Whether any table of the plan has a calculated or rollup column, so reading back is worth offering. */
export function hasComputedColumns(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>): boolean {
    return scenario.nodes.some((n) => {
        const detail = tables[n.table];
        return detail !== undefined && computedColumnsOf(detail).length > 0;
    });
}

/** The retrieve of one record with some of its columns. */
export function readBackUrl(entitySet: string, id: string, columns: readonly string[]): string {
    return `${entitySet}(${id})?$select=${columns.join(",")}`;
}

/** The function that works out one rollup column of one record now, and answers the record with that column. */
export function rollupUrl(entitySet: string, id: string, column: string): string {
    const target = encodeURIComponent(JSON.stringify({ "@odata.id": `${entitySet}(${id})` }));
    return `CalculateRollupField(Target=@p1,FieldName=@p2)?@p1=${target}&@p2='${column}'`;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface ReadBackOptions {
    /** Work out the rollup columns first (one request per record and rollup column). */
    recalculate: boolean;
}

export async function readBack(
    client: DataverseClient,
    scenario: Scenario,
    tables: Readonly<Record<string, TableDetail>>,
    created: readonly CreatedEvent[],
    options: ReadBackOptions,
): Promise<ReadBackResult> {
    const problems: ReadBackProblem[] = [];
    const jobs: Array<() => Promise<void>> = [];
    const cards: ReadBackCard[] = [];
    for (const node of scenario.nodes) {
        const detail = tables[node.table];
        const columns = detail ? computedColumnsOf(detail) : [];
        const own = created.filter((e) => e.nodeId === node.id).sort((a, b) => a.number - b.number);
        if (!detail || columns.length === 0 || own.length === 0) continue;
        const card: ReadBackCard = { nodeId: node.id, table: node.table, columns, records: [], created: own.length };
        cards.push(card);
        const set = detail.table.entitySetName;
        for (const event of own.slice(0, READ_BACK_RECORDS)) {
            jobs.push(async () => {
                if (options.recalculate) {
                    for (const column of columns.filter((c) => c.computed === "rollup")) {
                        try {
                            await client.getJson(rollupUrl(set, event.id, column.logicalName));
                        } catch (error) {
                            problems.push({ nodeId: node.id, number: event.number, step: "recalculate", column: column.logicalName, reason: message(error) });
                        }
                    }
                }
                try {
                    const row = await client.getJson(
                        readBackUrl(
                            set,
                            event.id,
                            columns.map((c) => c.logicalName),
                        ),
                    );
                    if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error("the answer is not a record");
                    // A record that could not be read is left out, not shown as a row of empty values.
                    card.records.push({ number: event.number, id: event.id, values: row as Record<string, unknown> });
                } catch (error) {
                    problems.push({ nodeId: node.id, number: event.number, step: "read", reason: message(error) });
                }
            });
        }
    }
    const worker = async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) {
            await job();
        }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_READS, jobs.length) }, worker));
    // The reads ran side by side: the records are listed by their number again.
    for (const card of cards) card.records.sort((a, b) => a.number - b.number);
    const order = new Map(cards.map((c, index) => [c.nodeId, index]));
    problems.sort((a, b) => (order.get(a.nodeId) ?? 0) - (order.get(b.nodeId) ?? 0) || a.number - b.number);
    return { cards, problems };
}
