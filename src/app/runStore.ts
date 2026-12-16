/**
 * The run of the current plan: starts executeRun with the plan's seed and metadata, keeps the
 * progress for the Lauf tab and lets the user abort. Once a run has started the plan rolls a
 * new seed, so the next run gets a new run id and the preview shows the next run.
 */
import { createStore } from "zustand/vanilla";
import { createRunId } from "../core/generate";
import { recordTotals } from "../core/plan";
import type { DataverseWriter } from "../core/ports";
import { executeRun, type RunEvent, type RunResult } from "../core/run";
import type { PlanStore } from "./planStore";

/** Created records listed in the log; failures and skipped records are always kept. */
const RECENT_LIMIT = 50;

export interface RunState {
    status: "idle" | "running" | "finished";
    runId: string | null;
    /** Records the run will create. */
    total: number;
    created: number;
    /** Failed and skipped records, in the order they happened. */
    failures: RunEvent[];
    /** The most recently created records, newest last. */
    recent: RunEvent[];
    result: RunResult | null;
    start(): Promise<void>;
    abort(): void;
}

export type RunStore = ReturnType<typeof createRunStore>;

export function createRunStore(writer: DataverseWriter, plan: PlanStore, now: () => Date = () => new Date()) {
    let controller: AbortController | null = null;

    return createStore<RunState>()((set, get) => ({
        status: "idle",
        runId: null,
        total: 0,
        created: 0,
        failures: [],
        recent: [],
        result: null,
        async start() {
            if (get().status === "running") return;
            const { scenario, tables, seed } = plan.getState();
            const total = [...recordTotals(scenario).values()].reduce((sum, n) => sum + n, 0);
            controller = new AbortController();
            set({ status: "running", runId: createRunId(seed), total, created: 0, failures: [], recent: [], result: null });
            const running = executeRun(scenario, tables, writer, {
                seed,
                now: now(),
                signal: controller.signal,
                onEvent: (event) =>
                    set((s) =>
                        event.outcome === "created"
                            ? { created: s.created + 1, recent: [...s.recent, event].slice(-RECENT_LIMIT) }
                            : { failures: [...s.failures, event] },
                    ),
            });
            plan.getState().reseed();
            const result = await running;
            controller = null;
            set({ status: "finished", result });
        },
        abort() {
            controller?.abort();
        },
    }));
}
