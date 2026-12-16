/**
 * The run log of the tool: loads the saved runs from the tool's preferences and adds every run that
 * finishes in the run store, whoever started it. A run that cannot be saved is still listed for
 * this session; `saveError` says why it will be gone after a restart. A log that could not be read is never
 * overwritten. The log is read once and saved whole, so two tool windows open at once overwrite each other's runs.
 */
import { createStore } from "zustand/vanilla";
import { addRunLogEntry, buildRunLogEntry, parseRunLog, RUN_LOG_LIMIT, type RunLogEntry } from "../core/run";
import type { DataverseClient, EnvironmentInfo, Preferences } from "../core/ports";
import type { RunState, RunStore } from "./runStore";

const PREFERENCE_KEY = "runLog";

export interface RunLogState {
    /** Newest first. */
    entries: RunLogEntry[];
    /** Why the last save failed, or null. */
    saveError: string | null;
    /** Why the saved runs could not be read, or null. */
    loadError: string | null;
    /** Reads the saved runs once; later calls wait for the first. */
    load(): Promise<void>;
    /**
     * Resolves when every run that has finished so far is in the log and saved (or has failed to save).
     * Works whichever listener of the run store the caller registered first.
     */
    flush(): Promise<void>;
}

export type RunLogStore = ReturnType<typeof createRunLogStore>;

interface RunLogDeps {
    /** Where the log is kept; without it the log lasts for this session only. */
    preferences?: Preferences;
    client: DataverseClient;
    run: RunStore;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createRunLogStore({ preferences, client, run }: RunLogDeps) {
    let loading: Promise<void> | null = null;
    /** True while the saved log could not be read; saving then would replace runs the tool cannot see. */
    let unreadable = false;
    /** Runs are added one after the other (a save that never settles holds back the runs after it), so two finished runs never overwrite each other's save. */
    let queue: Promise<void> = Promise.resolve();
    /** The environment the current run writes to, asked when it starts: the connection may change during a long run. */
    let environment: Promise<EnvironmentInfo | null> = Promise.resolve(null);

    return createStore<RunLogState>()((set, get) => {
        function read(): Promise<void> {
            // A host may throw instead of rejecting (an older PPTB without settings); starting from a resolved promise catches both.
            return Promise.resolve()
                .then(() => preferences?.get(PREFERENCE_KEY))
                .then(
                    (stored) => {
                        unreadable = false;
                        // Runs added to the log of this session before the saved ones could be read stay first.
                        const session = get().entries;
                        const saved = parseRunLog(stored).filter((e) => !session.some((s) => s.runId === e.runId));
                        set({ entries: [...session, ...saved].slice(0, RUN_LOG_LIMIT), loadError: null });
                    },
                    (reason: unknown) => {
                        unreadable = true;
                        set({ loadError: errorText(reason) });
                    },
                );
        }

        /**
         * Saving writes the whole log, so it must not start from a log that could not be read. Every save therefore
         * reads again first while the log is unreadable; it returns false when it still cannot be read.
         */
        async function ensureReadable(): Promise<boolean> {
            if (unreadable) {
                loading = read();
                await loading;
            }
            return !unreadable;
        }

        /** Adds the run as the run store held it when it finished. */
        async function add({ ran, runId, startedAt, records, failures, result, error }: RunState, runEnvironment: Promise<EnvironmentInfo | null>) {
            if (!ran || !runId || !startedAt) return;
            try {
                await get().load();
                const entry = buildRunLogEntry({ runId, at: startedAt, environment: await runEnvironment, ...ran, created: records, failures, result, error });
                set({ entries: addRunLogEntry(get().entries, entry) });
                if (!(await ensureReadable())) return;
                await preferences?.set(PREFERENCE_KEY, get().entries);
                set({ saveError: null });
            } catch (reason) {
                set({ saveError: errorText(reason) });
            }
        }

        run.subscribe((state, previous) => {
            if (state.status === "running" && previous.status !== "running") environment = client.getEnvironment().catch(() => null);
            if (previous.status === "running" && state.status === "finished") {
                const runEnvironment = environment;
                queue = queue.then(() => add(state, runEnvironment));
            }
        });

        return {
            entries: [],
            saveError: null,
            loadError: null,
            load() {
                loading ??= read();
                return loading;
            },
            async flush() {
                // Listeners of one change run one after the other; waiting a turn lets the log's own listener queue the run first.
                await Promise.resolve();
                for (let waited = queue; ; waited = queue) {
                    await waited;
                    if (waited === queue) return;
                }
            },
        };
    });
}
