/**
 * An AI agent launches the tool and waits for an answer. A plan to run lands on the canvas; the user
 * confirms the run as always, and the result goes back to the agent. Everything else the agent can
 * ask for is answered right away. The window closes when the answer is returned.
 */
import { createStore } from "zustand/vanilla";
import { errorAnswer, readAgentPlan, runAgentTool, runAnswer, type AgentToolResult } from "../core/agent";
import type { DataverseClient, InvocationHost } from "../core/ports";
import type { PlanStore } from "./planStore";
import type { RunLogStore } from "./runLogStore";
import type { RunStore } from "./runStore";

export interface AgentSessionState {
    /**
     * none: the user opened the tool. proposed: an AI plan waits for the user's decision. running: the user
     * confirmed and the run is under way. invalid: the plan could not be read and the AI was told.
     * answered: the AI has its answer. failed: the tool could not talk to the AI (see `error`).
     */
    status: "none" | "proposed" | "running" | "invalid" | "answered" | "failed";
    /** Why a plan was refused or the answer failed, in words for the banner. */
    error: string | null;
    open(): Promise<void>;
    /** The user does not want the proposed plan to run. Once the run has started it cannot be discarded. */
    decline(): Promise<void>;
}

export type AgentSession = ReturnType<typeof createAgentSession>;

interface AgentSessionDeps {
    host: InvocationHost;
    plan: PlanStore;
    run: RunStore;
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

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The props of App must stay the same for the life of the tool window: a second session would launch again. */
export function createAgentSession({ host, plan, run, log, logWaitMs = 5000, client, now }: AgentSessionDeps) {
    let opened = false;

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
            async open() {
                if (opened) return;
                opened = true;
                try {
                    const launch = await host.getLaunch();
                    if (!launch) return;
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
            async decline() {
                if (get().status !== "proposed") return;
                await answer({ status: "cancelled" });
            },
        };
    });
}
