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
    readBack as readComputedColumns,
    recordKey,
    type AutomationReport,
    type CreatedEvent,
    type FailureEvent,
    type ReadBackResult,
    type ResumeState,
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
    /** Where the run goes, so it can be continued only there. */
    environmentUrl?: string;
}

/** What continuing a run needs from its start: the seed and time its records were generated with, the extra headers and the links made. */
interface Session {
    seed: number;
    started: Date;
    headers: RequestHeaders | undefined;
    /** False when the headers could not be worked out (a user to act as was not found): a run that never began must not continue without them. */
    headersReady: boolean;
    linked: Set<string>;
    /** Records that exist in Dataverse but whose status steps failed, by record key: kept across parts, because only their failure event knows their id. */
    statusOnly: Map<string, string>;
    /** Set when records of the run are being or were deleted from the tool: the run cannot be continued any more. */
    deleted: boolean;
    environmentUrl: string | null;
}

/** What the read-back after a run found: the calculated and rollup columns of the first records of each card. */
type ReadBackState = { status: "idle" } | { status: "reading"; recalculate: boolean } | { status: "done"; recalculate: boolean; result: ReadBackResult };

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
    /** The environment the run was started for; null when the start did not say. */
    environmentUrl: string | null;
    /** True when the run finished but did not create everything (aborted, interrupted, or with failed records): `resume` can continue it. */
    resumable: boolean;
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
    /** Tells the store that records of the run are being deleted: it cannot be continued any more. */
    recordsDeleted(): void;
    /**
     * Continues the run that finished without everything created: the same run id, values and headers; only what is missing is
     * created (records that failed or were never sent, status steps that failed, links not made). Failed records are tried again.
     * Does nothing in another environment than the run started in (`environmentUrl` is where the tool is connected now).
     */
    resume(environmentUrl: string | undefined): Promise<void>;
    /** The read-back of the last run (see `readComputed`); starts again when the run is continued or a new one begins. */
    readBack: ReadBackState;
    /** True once the records of the last run are being deleted: there is nothing left to read back. */
    recordsGone: boolean;
    /**
     * Reads the calculated and rollup columns of the records the last run created (the first ones of each card), after the run
     * has ended; with `recalculate` the rollups are worked out first. Does nothing without a client or while a run is under way.
     */
    readComputed(recalculate: boolean): Promise<void>;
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

/** `client` looks up the records that cards for existing records stand for, finds automation and reads back calculated values; without it those are left out. */
export function createRunStore(writer: DataverseWriter, plan: PlanStore, now: () => Date = () => new Date(), client?: DataverseClient) {
    let controller: AbortController | null = null;
    /** Counts the automation checks, so the answer of an older one never replaces a newer one. */
    let checks = 0;
    /** Counts what makes a read-back stale: a new or continued run, or the records being deleted. */
    let reads = 0;
    let waiting: RunEvent[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    /** What the last run started with, to continue it. */
    let session: Session | null = null;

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
            // A record kept from an earlier part because only its failure knows its id is replaced by what this part says about it.
            const touched = new Set(events.map(recordKey));
            set((s) => ({
                created: s.created + created.length,
                recent: [...s.recent, ...created].slice(-RECENT_LIMIT),
                records: created.length > 0 ? s.records.concat(created) : s.records,
                failures:
                    failures.length > 0 || created.length > 0
                        ? [...s.failures.filter((f) => !(f.outcome === "failed" && f.id && touched.has(recordKey(f)))), ...failures]
                        : s.failures,
            }));
        };
        /** Runs the plan of `ran` (a first run, or the rest of one) and records how it ended. */
        async function runIt(
            scenario: Scenario,
            tables: Record<string, TableDetail>,
            current: Session,
            headers: Promise<RequestHeaders | undefined> | RequestHeaders | undefined,
            again?: ResumeState,
        ) {
            controller = new AbortController();
            waiting = [];
            const signal = controller.signal;
            const running = Promise.resolve(headers).then((h) =>
                executeRun(scenario, tables, writer, {
                    client,
                    ...(h ? { headers: h } : {}),
                    seed: current.seed,
                    now: current.started,
                    signal,
                    linked: current.linked,
                    ...(again ? { resume: again } : {}),
                    onEvent: (event) => {
                        // The core reads `statusOnly` when a group starts, before that group's events: changing it here is safe.
                        if (event.outcome === "created") current.statusOnly.delete(recordKey(event));
                        else if (event.outcome === "failed" && event.id && !event.link) current.statusOnly.set(recordKey(event), event.id);
                        waiting.push(event);
                        flushTimer ??= setTimeout(applyEvents, EVENT_INTERVAL_MS);
                    },
                }),
            );
            try {
                const result = await running;
                applyEvents();
                // A continued run reports the links of the part before it too, and everything created so far.
                set((s) => ({ result: { ...result, created: s.created, associated: current.linked.size } }));
            } catch (error) {
                applyEvents();
                set({ error: error instanceof Error ? error.message : String(error) });
            } finally {
                controller = null;
                const { result, error, failures } = get();
                set({
                    status: "finished",
                    resumable: current.headersReady && !current.deleted && (Boolean(result?.aborted) || error !== null || failures.length > 0),
                });
            }
        }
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
            environmentUrl: null,
            resumable: false,
            automation: null,
            readBack: { status: "idle" },
            recordsGone: false,
            async readComputed(recalculate) {
                const { status, ran, records, readBack: reading, recordsGone } = get();
                if (!client || status !== "finished" || !ran || recordsGone || reading.status === "reading") return;
                const mine = ++reads;
                set({ readBack: { status: "reading", recalculate } });
                try {
                    const result = await readComputedColumns(client, ran.scenario, ran.tables, records, { recalculate });
                    // A run that started or went on, or records that were deleted, in the meantime make this answer stale.
                    if (mine === reads) set({ readBack: { status: "done", recalculate, result } });
                } catch (error) {
                    // Every read answers for itself, so this is a bug; the buttons must not stay locked because of it.
                    if (mine === reads) set({ readBack: { status: "idle" } });
                    throw error;
                }
            },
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
                const started = now();
                set({
                    status: "running",
                    runId: createRunId(seed),
                    startedAt: started,
                    ran: { scenario, tables },
                    total: totalRecords(scenario),
                    created: 0,
                    failures: [],
                    recent: [],
                    records: [],
                    result: null,
                    error: null,
                    environmentUrl: options?.environmentUrl ?? null,
                    resumable: false,
                    readBack: { status: "idle" },
                    recordsGone: false,
                });
                reads++;
                session = {
                    seed,
                    started,
                    headers: undefined,
                    headersReady: false,
                    linked: new Set(),
                    statusOnly: new Map(),
                    deleted: false,
                    environmentUrl: options?.environmentUrl ?? null,
                };
                const current = session;
                const headers = runHeaders(client, options).then((h) => {
                    current.headers = h;
                    current.headersReady = true;
                    return h;
                });
                plan.getState().reseed();
                await runIt(scenario, tables, current, headers);
            },
            recordsDeleted() {
                if (session) session.deleted = true;
                reads++;
                set({ resumable: false, recordsGone: true, readBack: { status: "idle" } });
            },
            async resume(environmentUrl) {
                const { status, resumable, ran, records, failures } = get();
                if (status === "running" || !resumable || !ran || !session) return;
                // A run is continued only where it started: the records it built on are in that environment.
                if (session.environmentUrl !== null && environmentUrl !== session.environmentUrl) return;
                const current = session;
                // Everything that failed is tried again, so the list starts empty, except records that exist but are not in their status:
                // only their failure knows their id (cleanup and the run log need it) until a part of the run takes them there.
                const keep = failures.filter((f) => f.outcome === "failed" && f.id && !f.link);
                reads++;
                set({ status: "running", failures: keep, result: null, error: null, resumable: false, readBack: { status: "idle" } });
                await runIt(ran.scenario, ran.tables, current, current.headers, {
                    done: new Map(records.map((e) => [recordKey(e), e.id])),
                    statusOnly: current.statusOnly,
                });
            },
            abort() {
                controller?.abort();
            },
        };
    });
}
