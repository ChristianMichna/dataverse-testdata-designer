/**
 * The run log of the tool: loads the saved runs from the tool settings and adds every run that
 * finishes in the run store, whoever started it. A run that cannot be saved is still listed for
 * this session; `saveError` says why it will be gone after a restart.
 */
import { createStore } from "zustand/vanilla";
import { addRunLogEntry, buildRunLogEntry, parseRunLog, type RunLogEntry } from "../core/run";
import type { DataverseClient, SettingsStore } from "../core/ports";
import type { RunState, RunStore } from "./runStore";

const SETTINGS_KEY = "runLog";

export interface RunLogState {
    status: "loading" | "ready";
    /** Newest first. */
    entries: RunLogEntry[];
    /** Why the log could not be saved or read, or null. */
    saveError: string | null;
    /** Reads the saved runs once; later calls wait for the first. */
    load(): Promise<void>;
    /** Resolves when every run that has finished so far is in the log and saved (or has failed to save). */
    flush(): Promise<void>;
}

export type RunLogStore = ReturnType<typeof createRunLogStore>;

interface RunLogDeps {
    settings: SettingsStore;
    client: DataverseClient;
    run: RunStore;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createRunLogStore({ settings, client, run }: RunLogDeps) {
    let loading: Promise<void> | null = null;
    /** Runs are added one after the other, so two finished runs never overwrite each other's save. */
    let queue: Promise<void> = Promise.resolve();

    return createStore<RunLogState>()((set, get) => {
        /** Adds the run as the run store held it when it finished. */
        async function add({ ran, runId, startedAt, records, failures, result, error }: RunState): Promise<void> {
            if (!ran || !runId || !startedAt) return;
            try {
                await get().load();
                const environment = await client.getEnvironment().catch(() => null);
                const entry = buildRunLogEntry({ runId, at: startedAt, environment, ...ran, created: records, failures, result, error });
                const entries = addRunLogEntry(get().entries, entry);
                set({ entries });
                await settings.set(SETTINGS_KEY, entries);
                set({ saveError: null });
            } catch (reason) {
                set({ saveError: errorText(reason) });
            }
        }

        run.subscribe((state, previous) => {
            if (previous.status === "running" && state.status === "finished") queue = queue.then(() => add(state));
        });

        return {
            status: "loading",
            entries: [],
            saveError: null,
            load() {
                loading ??= settings.get(SETTINGS_KEY).then(
                    (stored) => set({ status: "ready", entries: parseRunLog(stored) }),
                    (reason: unknown) => set({ status: "ready", saveError: errorText(reason) }),
                );
                return loading;
            },
            flush: () => queue,
        };
    });
}
