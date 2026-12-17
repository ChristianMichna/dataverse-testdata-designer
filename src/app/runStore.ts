/**
 * The run of the current plan: starts executeRun with the plan's seed and metadata, keeps the
 * progress for the run tab and lets the user abort. Once a run has started the plan rolls a
 * new seed, so the next run gets a new run id and the preview shows the next run.
 */
import { createStore } from "zustand/vanilla";
import { createRunId } from "../core/generate";
import type { TableDetail } from "../core/metadata";
import { totalRecords, type Scenario } from "../core/plan";
import type { DataverseClient, DataverseWriter } from "../core/ports";
import { executeRun, type CreatedEvent, type FailureEvent, type RunResult } from "../core/run";
import type { PlanStore } from "./planStore";

/** Created records listed in the log; failures and skipped records are always kept. */
const RECENT_LIMIT = 50;

export interface RunState {
    status: "idle" | "running" | "finished";
    runId: string | null;
    /** When the run started. */
    startedAt: Date | null;
    /** The plan and metadata the last run used, so its cleanup still matches after the plan changes. */
    ran: { scenario: Scenario; tables: Record<string, TableDetail> } | null;
    /** Records the run will create. */
    total: number;
    created: number;
    /** Failed and skipped records, in the order they happened. */
    failures: FailureEvent[];
    /** The most recently created records, newest last. */
    recent: CreatedEvent[];
    /** Every created record, for the answer to an AI. */
    records: CreatedEvent[];
    result: RunResult | null;
    /** Set when the run stopped on an unexpected error rather than a failed record. */
    error: string | null;
    start(): Promise<void>;
    abort(): void;
}

export type RunStore = ReturnType<typeof createRunStore>;

/** `client` looks up the records that cards for existing records stand for. */
export function createRunStore(writer: DataverseWriter, plan: PlanStore, now: () => Date = () => new Date(), client?: DataverseClient) {
    let controller: AbortController | null = null;

    return createStore<RunState>()((set, get) => ({
        status: "idle",
        runId: null,
        startedAt: null,
        ran: null,
        total: 0,
        created: 0,
        failures: [],
        recent: [],
        records: [],
        result: null,
        error: null,
        async start() {
            if (get().status === "running") return;
            const { scenario, tables, seed } = plan.getState();
            const total = totalRecords(scenario);
            const started = now();
            controller = new AbortController();
            set({
                status: "running",
                runId: createRunId(seed),
                startedAt: started,
                ran: { scenario, tables },
                total,
                created: 0,
                failures: [],
                recent: [],
                records: [],
                result: null,
                error: null,
            });
            const running = executeRun(scenario, tables, writer, {
                client,
                seed,
                now: started,
                signal: controller.signal,
                onEvent: (event) =>
                    set((s) =>
                        event.outcome === "created"
                            ? { created: s.created + 1, recent: [...s.recent, event].slice(-RECENT_LIMIT), records: [...s.records, event] }
                            : { failures: [...s.failures, event] },
                    ),
            });
            plan.getState().reseed();
            try {
                set({ result: await running });
            } catch (error) {
                set({ error: error instanceof Error ? error.message : String(error) });
            } finally {
                controller = null;
                set({ status: "finished" });
            }
        },
        abort() {
            controller?.abort();
        },
    }));
}
