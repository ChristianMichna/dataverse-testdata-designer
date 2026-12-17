/**
 * "From a record": reads an existing record and its lookups and replaces the plan on the canvas with a plan like it
 * (see core/derive). Reading and checking happen before the canvas is touched, so a failed attempt leaves the plan alone.
 */
import { createStore } from "zustand/vanilla";
import { readAgentPlan } from "../core/agent";
import { derivePlanFromRecord, type DeriveRequest } from "../core/derive";
import type { ColumnInfo } from "../core/metadata";
import { canFindBy } from "../core/plan";
import type { DataverseClient } from "../core/ports";
import type { PlanStore } from "./planStore";
import type { TableDetails } from "./tableDetails";

export interface DeriveState {
    status: "idle" | "running" | "failed" | "done";
    error: string | null;
    /** Reads the plan from the record and puts it on the canvas; "done" once it is there. */
    derive(request: DeriveRequest): Promise<void>;
    /** Back to idle, for a dialog that opens again. */
    reset(): void;
}

export type DeriveStore = ReturnType<typeof createDeriveStore>;

export function createDeriveStore(client: DataverseClient, details: TableDetails, plan: PlanStore) {
    return createStore<DeriveState>()((set, get) => ({
        status: "idle",
        error: null,
        async derive(request) {
            if (get().status === "running") return;
            set({ status: "running", error: null });
            try {
                const derived = await derivePlanFromRecord(client, (table) => details.get(table), request);
                if (!derived.ok) return set({ status: "failed", error: derived.error });
                const read = readAgentPlan(derived.plan);
                if (!read.ok) return set({ status: "failed", error: read.error });
                await plan.getState().loadPlan(derived.name, read.scenario);
                set({ status: "done" });
            } catch (error) {
                set({ status: "failed", error: error instanceof Error ? error.message : String(error) });
            }
        },
        reset() {
            set({ status: "idle", error: null });
        },
    }));
}

/** The columns of a table a record can be found by. */
export async function findableColumns(details: TableDetails, table: string): Promise<ColumnInfo[]> {
    return (await details.get(table)).columns.filter(canFindBy);
}
