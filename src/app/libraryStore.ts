/**
 * The library of saved collections. It keeps them in the tool's preferences and moves them between the library
 * and the plan being designed. Saving is explicit: the plan on the canvas changes the library only when the user
 * saves. Every change reads the stored library again, changes the one entry and writes the library back, so two
 * tool windows open at once do not overwrite each other's collections. A library that cannot be read is never
 * overwritten, and entries the tool cannot read are written back as they were. Saving an entry that another window
 * changed meanwhile overwrites that one entry (last write wins). Known gap: a plan loaded by an import or an AI proposal
 * while a save is being written is not queued, so the save may mark it as its entry (the "Changed" badge shows it).
 */
import { createStore } from "zustand/vanilla";
import { buildLibrary, LIBRARY_LIMIT, parseLibrary, planCollection, removeEntry, upsertEntry, type LibraryEntry, type ParsedLibrary } from "../core/library";
import { collectionFileName, readCollection, serializeCollection } from "../core/plan";
import type { FileStore, Preferences } from "../core/ports";
import type { PlanStore } from "./planStore";

const PREFERENCE_KEY = "library";

type LibraryProblemCode = "load-failed" | "save-failed" | "library-full" | "not-found" | "export-failed";

/** Why the last action did not work; cleared by the next action that does. detail is technical. */
interface LibraryProblem {
    code: LibraryProblemCode;
    detail: string | null;
}

export interface LibraryState {
    /** Newest first. */
    entries: LibraryEntry[];
    /** Stored entries the tool could not read; they are kept as they are. */
    damaged: number;
    problem: LibraryProblem | null;
    /**
     * Reads the saved collections again; call it whenever the library comes into view. A library that cannot be
     * read is reported as a problem unless `quiet` is set, which the start of the tool uses so that a host
     * without settings does not complain before the user wants the library.
     */
    load(options?: { quiet?: boolean }): Promise<void>;
    /** Saves the plan to the entry it belongs to, or as a new entry. Returns false when it could not be saved. */
    saveCurrent(): Promise<boolean>;
    /** Saves the plan as a new entry and keeps working on that one. */
    saveAsNew(): Promise<boolean>;
    /** Replaces the plan with the entry; the caller asks first when the plan has unsaved changes. */
    open(id: string): Promise<void>;
    /** Adds a copy of an entry; the plan stays as it is. */
    duplicate(id: string): Promise<boolean>;
    remove(id: string): Promise<boolean>;
    /** Writes an entry to a collection file; a cancelled dialog changes nothing. */
    exportEntry(id: string): Promise<void>;
    /** Replaces the plan with an empty one. */
    startNew(): Promise<void>;
}

export type LibraryStore = ReturnType<typeof createLibraryStore>;

export interface LibraryDeps {
    /** Where the collections are kept; without it they last for this session only. */
    preferences?: Preferences;
    plan: PlanStore;
    files: FileStore;
    defaults: { copyOf(name: string): string };
    now?: () => Date;
    newId?: () => string;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const randomId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

type Change = (entries: readonly LibraryEntry[]) => LibraryEntry[] | LibraryProblemCode;

export function createLibraryStore({ preferences, plan, files, defaults, now = () => new Date(), newId = randomId }: LibraryDeps) {
    /** What a host without preferences keeps for this session. */
    let session: unknown;
    /** Changes run one after the other, so two actions of one window never read the same state. */
    let queue: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
        const result = queue.then(task);
        queue = result.catch(() => undefined);
        return result;
    };

    async function readStored(): Promise<{ parsed: ParsedLibrary; detail: string | null }> {
        try {
            // A host may throw instead of rejecting (an older PPTB without settings), so this starts from a resolved promise.
            const value = await Promise.resolve().then(() => (preferences ? preferences.get(PREFERENCE_KEY) : session));
            const parsed = parseLibrary(value);
            return { parsed, detail: parsed.ok ? null : "The saved library has a format this version does not know" };
        } catch (error) {
            return { parsed: { ok: false }, detail: errorText(error) };
        }
    }

    return createStore<LibraryState>()((set, get) => {
        async function load(quiet: boolean): Promise<void> {
            const { parsed, detail } = await readStored();
            if (!parsed.ok) set({ problem: quiet ? null : { code: "load-failed", detail } });
            else set({ entries: parsed.entries, damaged: parsed.damaged.length, problem: null });
        }

        /** Reads, changes one entry, writes. Returns false and sets `problem` when that was not possible. Runs inside a turn. */
        async function mutateNow(change: Change): Promise<boolean> {
            const { parsed, detail } = await readStored();
            if (!parsed.ok) {
                set({ problem: { code: "load-failed", detail } });
                return false;
            }
            const next = change(parsed.entries);
            if (typeof next === "string") {
                set({ entries: parsed.entries, damaged: parsed.damaged.length, problem: { code: next, detail: null } });
                return false;
            }
            try {
                const value = buildLibrary(next, parsed.damaged);
                if (preferences) await preferences.set(PREFERENCE_KEY, value);
                else session = value;
            } catch (error) {
                set({ entries: parsed.entries, damaged: parsed.damaged.length, problem: { code: "save-failed", detail: errorText(error) } });
                return false;
            }
            set({ entries: next, damaged: parsed.damaged.length, problem: null });
            return true;
        }

        const mutate = (change: Change) => inTurn(() => mutateNow(change));

        /** Entries are written the way reading them gives them, so what the library shows is what a restart shows. */
        function entryFor(id: string): LibraryEntry | null {
            const { name, scenario, otherScenarios } = plan.getState();
            const read = readCollection(planCollection(name, scenario, otherScenarios));
            return read.ok ? { id, savedAt: now().toISOString(), collection: read.collection } : null;
        }

        const add =
            (entry: LibraryEntry): Change =>
            (entries) =>
                entries.length >= LIBRARY_LIMIT && !entries.some((e) => e.id === entry.id) ? "library-full" : upsertEntry(entries, entry);

        /**
         * The id and the snapshot of the plan are taken when the save's turn comes, not when it was asked for: a second
         * save of a new plan (double click, held Ctrl+S) then finds the entry the first one made and updates it.
         */
        function save(pickId: () => string): Promise<boolean> {
            return inTurn(async () => {
                const id = pickId();
                const entry = entryFor(id);
                if (!entry) {
                    set({ problem: { code: "save-failed", detail: "The plan is not a valid collection" } });
                    return false;
                }
                const saved = await mutateNow(add(entry));
                if (saved) plan.getState().setSource(id);
                return saved;
            });
        }

        return {
            entries: [],
            damaged: 0,
            problem: null,
            load: (options) => inTurn(() => load(options?.quiet ?? false)),
            saveCurrent: () => save(() => plan.getState().source ?? newId()),
            saveAsNew: () => save(newId),
            async open(id) {
                // In the queue, so it never lands between a save and the moment that save marks the plan as its entry.
                // The entry is read from the stored library: another window may have saved a newer version since the list was loaded.
                /** Holds the load of the tables' metadata, which must not hold up the queue. */
                const metadata: { loading?: Promise<void> } = {};
                await inTurn(async () => {
                    const { parsed, detail } = await readStored();
                    if (!parsed.ok) {
                        set({ problem: { code: "load-failed", detail } });
                        return;
                    }
                    set({ entries: parsed.entries, damaged: parsed.damaged.length });
                    const entry = parsed.entries.find((e) => e.id === id);
                    const [scenario, ...others] = entry?.collection.scenarios ?? [];
                    if (!entry || !scenario) {
                        set({ problem: { code: "not-found", detail: null } });
                        return;
                    }
                    set({ problem: null });
                    // The plan is replaced at once (loadPlan sets it before it waits); the metadata loads after the turn.
                    metadata.loading = plan.getState().loadPlan(entry.collection.name, scenario, others, id);
                });
                await metadata.loading;
            },
            duplicate(id) {
                return mutate((entries) => {
                    const original = entries.find((e) => e.id === id);
                    if (!original) return "not-found";
                    const copy = {
                        id: newId(),
                        savedAt: now().toISOString(),
                        collection: { ...original.collection, name: defaults.copyOf(original.collection.name) },
                    };
                    return add(copy)(entries);
                });
            },
            async remove(id) {
                const removed = await mutate((entries) => (entries.some((e) => e.id === id) ? removeEntry(entries, id) : "not-found"));
                if (removed && plan.getState().source === id) plan.getState().setSource(null);
                return removed;
            },
            async exportEntry(id) {
                const entry = get().entries.find((e) => e.id === id);
                if (!entry) {
                    set({ problem: { code: "not-found", detail: null } });
                    return;
                }
                try {
                    await files.saveText(collectionFileName(entry.collection.name), serializeCollection(entry.collection));
                    set({ problem: null });
                } catch (error) {
                    set({ problem: { code: "export-failed", detail: errorText(error) } });
                }
            },
            startNew() {
                // Queued like a save, so a save that is still being written cannot mark the new plan as its entry.
                return inTurn(() => {
                    plan.getState().reset();
                    return Promise.resolve();
                });
            },
        };
    });
}
