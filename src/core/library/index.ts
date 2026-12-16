/**
 * The library: the collections the user saved inside the tool, kept in the tool's preferences so they
 * outlive the window, like collections in Postman. Every entry holds the collection exactly as the
 * collection file does, plus an id and the time it was saved, so export, import and library agree.
 *
 * The stored value comes back from the host as untyped JSON. parseLibrary checks every entry with the
 * rules of the collection file; an entry it cannot read is handed back as is (`damaged`) so that saving
 * another collection writes it back untouched, and a value that is no library at all is refused, so the
 * tool never overwrites data it does not understand. A collection of a newer file version fails the collection
 * checks, so it is kept as damaged too; this version never rewrites what it cannot read in full.
 */
import { searchByName } from "../metadata";
import { createCollection, readCollection, type Collection, type Scenario } from "../plan";

/** Collections the library takes; keeps the stored value small. */
export const LIBRARY_LIMIT = 200;

export interface LibraryEntry {
    id: string;
    /** ISO time of the last save. */
    savedAt: string;
    collection: Collection;
}

interface StoredLibrary {
    version: 1;
    collections: unknown[];
}

export type ParsedLibrary = { ok: true; entries: LibraryEntry[]; damaged: unknown[] } | { ok: false };

/** The value to store: readable entries first, then the damaged ones that were found and are kept. */
export function buildLibrary(entries: readonly LibraryEntry[], damaged: readonly unknown[] = []): StoredLibrary {
    return { version: 1, collections: [...entries, ...damaged] };
}

function readEntry(value: unknown): LibraryEntry | null {
    if (value === null || typeof value !== "object") return null;
    const { id, savedAt, collection } = value as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || typeof savedAt !== "string" || Number.isNaN(Date.parse(savedAt))) return null;
    const parsed = readCollection(collection);
    return parsed.ok ? { id, savedAt, collection: parsed.collection } : null;
}

/** Nothing stored yet reads as an empty library. */
export function parseLibrary(value: unknown): ParsedLibrary {
    if (value === undefined || value === null) return { ok: true, entries: [], damaged: [] };
    if (typeof value !== "object" || Array.isArray(value)) return { ok: false };
    const { version, collections } = value as Record<string, unknown>;
    if (version !== 1 || !Array.isArray(collections)) return { ok: false };
    const entries: LibraryEntry[] = [];
    const damaged: unknown[] = [];
    for (const stored of collections as unknown[]) {
        const entry = readEntry(stored);
        // A second entry with the same id could not be told apart; it stays untouched like a damaged one.
        if (entry && !entries.some((e) => e.id === entry.id)) entries.push(entry);
        else damaged.push(stored);
    }
    return { ok: true, entries, damaged };
}

/** The entry replaces the one with its id, or comes first as the newest. A replaced entry moves to the front too: it was saved last. */
export function upsertEntry(entries: readonly LibraryEntry[], entry: LibraryEntry): LibraryEntry[] {
    return [entry, ...entries.filter((e) => e.id !== entry.id)];
}

export function removeEntry(entries: readonly LibraryEntry[], id: string): LibraryEntry[] {
    return entries.filter((e) => e.id !== id);
}

/** Looks at the name of the collection, its scenarios, the tables on its cards and their aliases. */
export function searchLibrary(entries: readonly LibraryEntry[], query: string): LibraryEntry[] {
    return searchByName(entries, query, ({ collection }) => [
        collection.name,
        ...collection.scenarios.flatMap((s) => [s.name, ...s.nodes.flatMap((n) => (n.alias ? [n.table, n.alias] : [n.table]))]),
    ]);
}

/** The plan as the library keeps it. */
export function planCollection(name: string, scenario: Scenario, otherScenarios: readonly Scenario[]): Collection {
    return createCollection(name, [scenario, ...otherScenarios]);
}

interface PlanSnapshot {
    name: string;
    scenario: Scenario;
    otherScenarios: readonly Scenario[];
    /** The id of the library entry the plan was opened from or last saved to; null for a new or imported plan. */
    source: string | null;
}

/** The collection the way reading it gives it, so the order of keys never makes two equal plans look different. */
function canonical(collection: Collection): string {
    const read = readCollection(collection);
    return JSON.stringify(read.ok ? read.collection : collection);
}

/**
 * True when closing or replacing the plan would lose work: a plan that came from an entry and differs from it,
 * or a drawn plan that is in no entry. An empty plan has nothing to lose.
 */
export function hasUnsavedChanges(entries: readonly LibraryEntry[], plan: PlanSnapshot): boolean {
    const saved = plan.source === null ? undefined : entries.find((e) => e.id === plan.source);
    if (saved) return canonical(saved.collection) !== canonical(planCollection(plan.name, plan.scenario, plan.otherScenarios));
    return plan.scenario.nodes.length > 0 || plan.otherScenarios.length > 0;
}
