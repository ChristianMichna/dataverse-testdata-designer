/**
 * The run of the current plan: starts executeRun with the plan's seed and metadata, keeps the
 * progress for the run tab and lets the user abort. Once a run has started the plan rolls a
 * new seed, so the next run gets a new run id and the preview shows the next run.
 */
import { createStore } from "zustand/vanilla";
import { createRunId } from "../core/generate";
import type { TableDetail } from "../core/metadata";
import { totalRecords, type Scenario } from "../core/plan";
import type { DataverseClient, DataverseWriter, RequestHeaders } from "../core/ports";
import {
    BYPASS_PLUGINS_HEADERS,
    estimateRun,
    executeRun,
    findAutomation,
    impersonationHeaders,
    type AutomationReport,
    type CreatedEvent,
    type FailureEvent,
    type RunEstimate,
    type RunEvent,
    type RunResult,
} from "../core/run";
import type { PlanStore } from "./planStore";

/** Created records listed in the log; failures and skipped records are always kept. */
const RECENT_LIMIT = 50;
/**
 * Events of a run come in bursts (a batch of 100 records answers at once on a host with createMultiple) and by the thousand. They are applied to the
 * state together at most this often: one update per record would copy the growing record list every time.
 */
const EVENT_INTERVAL_MS = 100;

interface StartOptions {
    skipPlugins?: boolean;
    runAs?: string;
}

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
    /** Every created record: the answer to an AI, the run log and the cleanup read it once the run is finished. */
    records: CreatedEvent[];
    result: RunResult | null;
    /** Set when the run stopped on an unexpected error rather than a failed record. */
    error: string | null;
    /** What reacts to the tables of the plan (plug-ins, workflows, flows); null until `checkAutomation` has answered. */
    automation: AutomationReport | null;
    /** Reads the automation on the tables the plan writes to, for the confirmation. */
    checkAutomation(): Promise<void>;
    /** What a run of the plan on the canvas would cost on this host, for the confirmation. */
    estimate(): RunEstimate;
    /**
     * `skipPlugins` sends the header that skips custom plug-ins with every request of the run; `runAs` is the full name
     * of a user the run acts as (found before anything is written, the run stops with an error when nobody has that name).
     */
    start(options?: StartOptions): Promise<void>;
    abort(): void;
}

/** The extra headers of a run: the plug-in bypass and the user to act as (found first; a user that is asked for but cannot be looked up stops the run). */
async function runHeaders(client: DataverseClient | undefined, options?: StartOptions): Promise<RequestHeaders | undefined> {
    if (options?.runAs && !client) throw new Error("This host cannot look up users, so the run cannot act as one and nothing was created.");
    const asUser = options?.runAs && client ? await impersonationHeaders(client, options.runAs) : {};
    const headers = { ...(options?.skipPlugins ? BYPASS_PLUGINS_HEADERS : {}), ...asUser };
    return Object.keys(headers).length > 0 ? headers : undefined;
}

export type RunStore = ReturnType<typeof createRunStore>;

/** `client` looks up the records that cards for existing records stand for. */
export function createRunStore(writer: DataverseWriter, plan: PlanStore, now: () => Date = () => new Date(), client?: DataverseClient) {
    let controller: AbortController | null = null;
    /** Counts the automation checks, so the answer of an older one never replaces a newer one. */
    let checks = 0;
    let waiting: RunEvent[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | undefined;

    return createStore<RunState>()((set, get) => {
        /** Applies the events that came in since the last time, in one update. */
        const applyEvents = () => {
            clearTimeout(flushTimer);
            flushTimer = undefined;
            const events = waiting;
            waiting = [];
            if (events.length === 0) return;
            const created = events.filter((e): e is CreatedEvent => e.outcome === "created");
            const failures = events.filter((e): e is FailureEvent => e.outcome !== "created");
            set((s) => ({
                created: s.created + created.length,
                recent: [...s.recent, ...created].slice(-RECENT_LIMIT),
                records: created.length > 0 ? s.records.concat(created) : s.records,
                failures: failures.length > 0 ? [...s.failures, ...failures] : s.failures,
            }));
        };
        return {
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
            automation: null,
            estimate() {
                const { scenario, tables } = plan.getState();
                return estimateRun(scenario, tables, { batches: writer.createMany !== undefined });
            },
            async checkAutomation() {
                const check = ++checks;
                set({ automation: null });
                const { scenario } = plan.getState();
                // Cards for existing records are only read, so what reacts to writes on their tables does not matter.
                const written = scenario.nodes.filter((n) => !n.existing).map((n) => n.table);
                const report = client ? await findAutomation(client, written) : { tables: [], incomplete: false };
                if (check === checks) set({ automation: report });
            },
            async start(options) {
                if (get().status === "running") return;
                const { scenario, tables, seed } = plan.getState();
                const total = totalRecords(scenario);
                const started = now();
                controller = new AbortController();
                waiting = [];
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
                const signal = controller.signal;
                const running = runHeaders(client, options).then((headers) =>
                    executeRun(scenario, tables, writer, {
                        client,
                        ...(headers ? { headers } : {}),
                        seed,
                        now: started,
                        signal,
                        onEvent: (event) => {
                            waiting.push(event);
                            flushTimer ??= setTimeout(applyEvents, EVENT_INTERVAL_MS);
                        },
                    }),
                );
                plan.getState().reseed();
                try {
                    const result = await running;
                    applyEvents();
                    set({ result });
                } catch (error) {
                    applyEvents();
                    set({ error: error instanceof Error ? error.message : String(error) });
                } finally {
                    controller = null;
                    set({ status: "finished" });
                }
            },
            abort() {
                controller?.abort();
            },
        };
    });
}
