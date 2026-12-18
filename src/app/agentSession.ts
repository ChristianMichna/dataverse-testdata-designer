/**
 * An AI agent launches the tool and waits for an answer. A plan to run lands on the canvas; the user
 * confirms the run as always, and the result goes back to the agent. A cleanup of one run waits for the
 * user's confirmation the same way. Everything else the agent can ask for is answered right away. The window closes when the answer is returned.
 */
import { createStore } from "zustand/vanilla";
import { errorAnswer, readAgentPlan, readCleanupRequest, runAgentTool, runAnswer, type AgentToolResult } from "../core/agent";
import type { TableDetail } from "../core/metadata";
import { cleanupQueries, type Scenario } from "../core/plan";
import type { DataverseClient, EnvironmentInfo, InvocationHost } from "../core/ports";
import type { CleanupStore } from "./cleanupStore";
import type { PlanStore } from "./planStore";
import type { RunLogStore } from "./runLogStore";
import type { RunStore } from "./runStore";

interface CleanupAsk {
    runId: string;
    tables: string[];
    environment: EnvironmentInfo;
}

export interface AgentSessionState {
    /**
     * none: the user opened the tool. proposed: an AI plan waits for the user's decision. running: the user
     * confirmed and the run is under way. cleanup: the AI asked to delete the records of one run and waits for the
     * user's decision (see `cleanupAsk`). invalid: the plan could not be read and the AI was told.
     * answered: the AI has its answer. failed: the tool could not talk to the AI (see `error`).
     */
    status: "none" | "proposed" | "running" | "cleanup" | "invalid" | "answered" | "failed";
    /** What an AI asked to clean up: the run, the tables its job deletes from and the environment it is made in (kept while the job is made). */
    cleanupAsk: CleanupAsk | null;
    /** Why a plan was refused or the answer failed, in words for the banner. */
    error: string | null;
    open(): Promise<void>;
    /** The user agrees to the cleanup the AI asked for: one bulk-delete job for its run. */
    confirmCleanup(): Promise<void>;
    /** The user does not want the proposed plan to run. Once the run has started it cannot be discarded. */
    decline(): Promise<void>;
}

export type AgentSession = ReturnType<typeof createAgentSession>;

interface AgentSessionDeps {
    host: InvocationHost;
    plan: PlanStore;
    run: RunStore;
    cleanup: CleanupStore;
    /** The run is in the log before the AI gets its answer, because the answer closes the window. */
    log: RunLogStore;
    /** Longest wait for the log before the AI is answered anyway; the answer matters more than the log. */
    logWaitMs?: number;
    client: DataverseClient;
    now: () => Date;
}

/** Resolves when `work` does or after `ms`, whichever comes first, and leaves no timer behind. */
async function atMost(work: Promise<void>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
    });
    try {
        // The AI's answer must not depend on the log: whatever the log does, the race ends.
        await Promise.race([work.catch(() => undefined), timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/** The plan and tables of a cleanup as they were when the AI asked; the user confirms exactly this. */
interface CleanupRequest {
    scenario: Scenario;
    tables: Readonly<Record<string, TableDetail>>;
    ask: CleanupAsk;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The props of App must stay the same for the life of the tool window: a second session would launch again. */
export function createAgentSession({ host, plan, run, cleanup, log, logWaitMs = 5000, client, now }: AgentSessionDeps) {
    let opened = false;
    /** What the user is asked to confirm for a cleanup, kept as it was when the AI asked. */
    let cleanupRequest: CleanupRequest | null = null;

    return createStore<AgentSessionState>()((set, get) => {
        /**
         * Hands the answer to the AI once; the host ends the launch with it. The status leaves "proposed" before
         * the host is asked, so a second click cannot answer twice; it turns to "failed" if the host refuses.
         */
        async function answer(result: AgentToolResult, status: AgentSessionState["status"] = "answered") {
            set({ status });
            try {
                await host.returnData(result);
            } catch (error) {
                set({ status: "failed", error: errorText(error) });
            }
        }

        /** Shows the plan of the run on the canvas and waits for the user to agree to one bulk-delete job for its run id. */
        async function proposeCleanup(launch: Record<string, unknown>) {
            const read = readCleanupRequest(launch);
            if (!read.ok) {
                set({ error: read.error });
                await answer(errorAnswer(new Error(read.error)), "invalid");
                return;
            }
            await plan.getState().loadPlan(read.name, read.scenario);
            const { tables } = plan.getState();
            const jobTables = cleanupQueries(read.scenario, tables, read.runId).map((q) => q.table);
            const environment = await client.getEnvironment().catch(() => null);
            if (!environment) {
                const error = "No connection is selected in Power Platform ToolBox. Select one for this tool and call again.";
                set({ error });
                await answer(errorAnswer(new Error(error)), "invalid");
                return;
            }
            if (jobTables.length === 0) {
                const error = "None of the plan's tables has a column that carries the run prefix, so a cleanup job cannot find any record.";
                set({ error });
                await answer(errorAnswer(new Error(error)), "invalid");
                return;
            }
            const ask = { runId: read.runId, tables: jobTables, environment };
            cleanupRequest = { scenario: read.scenario, tables, ask };
            set({ status: "cleanup", cleanupAsk: ask });
        }

        function followRun() {
            const stop = run.subscribe((state) => {
                if (get().status === "proposed" && state.status === "running") set({ status: "running" });
                if (get().status !== "running" || state.status !== "finished") return;
                stop();
                const { ran, runId, result, records, failures, error } = state;
                if (!ran || !runId) {
                    void answer(errorAnswer(new Error(error ?? "The run did not start.")));
                    return;
                }
                const finished = runAnswer({ scenario: ran.scenario, tables: ran.tables, runId, result, created: records, failures, error });
                void atMost(log.getState().flush(), logWaitMs).then(() => answer(finished));
            });
        }

        return {
            status: "none",
            error: null,
            cleanupAsk: null,
            async open() {
                if (opened) return;
                opened = true;
                try {
                    const launch = await host.getLaunch();
                    if (!launch) return;
                    if (launch.action === "cleanup") {
                        await proposeCleanup(launch);
                        return;
                    }
                    if (launch.action !== "run") {
                        await answer(await runAgentTool(launch, { client, now, seed: () => plan.getState().seed }));
                        return;
                    }
                    const read = readAgentPlan(launch.plan);
                    if (!read.ok) {
                        set({ error: read.error });
                        await answer(errorAnswer(new Error(read.error)), "invalid");
                        return;
                    }
                    await plan.getState().loadPlan(read.name, read.scenario);
                    set({ status: "proposed" });
                    followRun();
                } catch (error) {
                    set({ status: "failed", error: errorText(error) });
                }
            },
            async confirmCleanup() {
                const request = cleanupRequest;
                if (get().status !== "cleanup" || !request) return;
                cleanupRequest = null;
                // The status leaves "cleanup" before anything is sent, so a second click cannot create a second job.
                set({ status: "running" });
                // The user agreed to a job in the environment that was named; the connection may have changed since.
                const current = await client.getEnvironment().catch(() => null);
                if (current?.url !== request.ask.environment.url) {
                    await answer(errorAnswer(new Error("The connection changed while the user was deciding, so no job was created. Ask again.")));
                    return;
                }
                const { runId, tables } = request.ask;
                await cleanup.getState().createBulkDeleteJob(request.scenario, request.tables, runId);
                const { job } = cleanup.getState();
                if (job.status === "created") await answer({ status: "success", result: { runId, jobName: job.name, tables } });
                else await answer(errorAnswer(new Error(job.status === "failed" ? job.error : "The bulk-delete job was not created.")));
            },
            async decline() {
                if (get().status !== "proposed" && get().status !== "cleanup") return;
                cleanupRequest = null;
                await answer({ status: "cancelled" });
            },
        };
    });
}
