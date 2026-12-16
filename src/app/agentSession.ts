/**
 * An AI agent launches the tool and waits for an answer. A plan to run lands on the canvas; the user
 * confirms the run as always, and the result goes back to the agent. Everything else the agent can
 * ask for is answered right away. The window closes when the answer is returned.
 */
import { createStore } from "zustand/vanilla";
import { errorAnswer, readAgentPlan, runAgentTool, runAnswer, type AgentToolResult } from "../core/agent";
import type { DataverseClient, InvocationHost } from "../core/ports";
import type { PlanStore } from "./planStore";
import type { RunStore } from "./runStore";

export interface AgentSessionState {
    /**
     * none: the user opened the tool. proposed: an AI plan waits for the user's decision.
     * invalid: the plan could not be read and the AI was told. answered: the AI has its answer.
     */
    status: "none" | "proposed" | "invalid" | "answered";
    /** Why an invalid plan was refused, in the AI's words. */
    error: string | null;
    open(): Promise<void>;
    /** The user does not want the proposed plan to run. */
    decline(): Promise<void>;
}

export type AgentSession = ReturnType<typeof createAgentSession>;

interface AgentSessionDeps {
    host: InvocationHost;
    plan: PlanStore;
    run: RunStore;
    client: DataverseClient;
    now: () => Date;
}

export function createAgentSession({ host, plan, run, client, now }: AgentSessionDeps) {
    let opened = false;

    return createStore<AgentSessionState>()((set, get) => {
        /** An answer goes back once; the host ends the launch with it. */
        async function answer(result: AgentToolResult, status: AgentSessionState["status"] = "answered") {
            set({ status });
            await host.returnData(result);
        }

        function answerWhenRunEnds() {
            const stop = run.subscribe((state) => {
                if (state.status !== "finished" || get().status !== "proposed") return;
                stop();
                const { ran, result, records, failures, error } = state;
                void answer(
                    ran && result
                        ? runAnswer({ scenario: ran.scenario, tables: ran.tables, result, created: records, failures })
                        : errorAnswer(new Error(error ?? "The run did not finish.")),
                );
            });
        }

        return {
            status: "none",
            error: null,
            async open() {
                if (opened) return;
                opened = true;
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
                answerWhenRunEnds();
            },
            async decline() {
                if (get().status !== "proposed") return;
                await answer({ status: "cancelled" });
            },
        };
    });
}
