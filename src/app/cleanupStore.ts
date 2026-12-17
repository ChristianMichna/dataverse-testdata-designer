/**
 * The two things the cleanup tab can do beyond showing queries, both only after the user confirmed: delete the records
 * the last run created, and create a Dataverse bulk-delete job that finds records by the run prefix.
 */
import { createStore } from "zustand/vanilla";
import type { TableDetail } from "../core/metadata";
import { bulkDeleteAction, cleanupQueries, type Scenario } from "../core/plan";
import type { DataverseWriter } from "../core/ports";
import { deleteCreatedRecords, type CreatedRecord, type DeleteResult } from "../core/run";
import type { RunStore } from "./runStore";

export interface CleanupState {
    /** Deleting the records of the last run. */
    deleting: { status: "idle" | "running" | "finished"; total: number; deleted: number; failed: number; result: DeleteResult | null; error: string | null };
    /** The bulk-delete job: created (with its name), refused (with the reason) or not tried yet. */
    job: { status: "idle" | "creating" | "created" | "failed"; name: string | null; error: string | null };
    /** Deletes every record the last run of this session created, children first. */
    deleteLastRun(): Promise<void>;
    abortDelete(): void;
    /** Creates one bulk-delete job for the tables of `scenario`: for one run (runId given) or for every run (null). */
    createBulkDeleteJob(scenario: Scenario, tables: Readonly<Record<string, TableDetail>>, runId: string | null): Promise<void>;
}

export type CleanupStore = ReturnType<typeof createCleanupStore>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createCleanupStore(writer: DataverseWriter, run: RunStore, now: () => Date = () => new Date()) {
    let controller: AbortController | null = null;
    const idle = { status: "idle", total: 0, deleted: 0, failed: 0, result: null, error: null } as const;

    return createStore<CleanupState>()((set, get) => ({
        deleting: idle,
        job: { status: "idle", name: null, error: null },
        async deleteLastRun() {
            const { ran, records, failures, status } = run.getState();
            if (get().deleting.status === "running" || status === "running" || !ran) return;
            // Records whose status steps failed are in Dataverse too.
            const stillThere: CreatedRecord[] = [
                ...records.map((r) => ({ nodeId: r.nodeId, table: ran.scenario.nodes.find((n) => n.id === r.nodeId)?.table ?? "", id: r.id })),
                ...failures.flatMap((f) =>
                    f.outcome === "failed" && f.id
                        ? [{ nodeId: f.nodeId, table: ran.scenario.nodes.find((n) => n.id === f.nodeId)?.table ?? "", id: f.id }]
                        : [],
                ),
            ].filter((r) => r.table !== "");
            controller = new AbortController();
            set({ deleting: { ...idle, status: "running", total: stillThere.length } });
            try {
                const result = await deleteCreatedRecords(ran.scenario, stillThere, writer, {
                    signal: controller.signal,
                    onProgress: (deleted, failed) => set((s) => ({ deleting: { ...s.deleting, deleted, failed } })),
                });
                set((s) => ({ deleting: { ...s.deleting, result } }));
            } catch (error) {
                set((s) => ({ deleting: { ...s.deleting, error: message(error) } }));
            } finally {
                controller = null;
                set((s) => ({ deleting: { ...s.deleting, status: "finished" } }));
            }
        },
        abortDelete() {
            controller?.abort();
        },
        async createBulkDeleteJob(scenario, tables, runId) {
            if (get().job.status === "creating") return;
            const name = runId ? `Testdata cleanup ${runId}` : "Testdata cleanup (all runs)";
            set({ job: { status: "creating", name, error: null } });
            try {
                await writer.execute(bulkDeleteAction(cleanupQueries(scenario, tables, runId), name, now()));
                set({ job: { status: "created", name, error: null } });
            } catch (error) {
                set({ job: { status: "failed", name, error: message(error) } });
            }
        },
    }));
}
