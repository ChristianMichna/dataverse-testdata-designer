/**
 * Explorer state: the table catalog of the connected environment, search and filter, and
 * the table picked for the columns tab with its metadata. Plain Zustand store without React,
 * so it can run headless later (MCP).
 */
import { createStore } from "zustand/vanilla";
import {
    isRequired,
    loadSolutions,
    loadSolutionTables,
    loadTableCatalog,
    searchColumns,
    searchTables,
    type ColumnInfo,
    type SolutionSummary,
    type TableDetail,
    type TableSummary,
} from "../core/metadata";
import type { DataverseClient, EnvironmentInfo } from "../core/ports";
import type { MetadataCache } from "./metadataCache";
import { createTableDetails, type TableDetails } from "./tableDetails";

type TableFilter = "all" | "custom";
type ColumnFilter = "all" | "required" | "lookups";

/** Metadata of the picked table. `table` says which table the status belongs to. */
type DetailState =
    | { status: "idle"; table: null }
    | { status: "loading"; table: string }
    | { status: "ready"; table: string; data: TableDetail }
    | { status: "error"; table: string; error: string };

/** The solution the table list is narrowed to. `id` says which solution the status belongs to. */
type SolutionFilter =
    { id: string; status: "loading" } | { id: string; status: "ready"; tables: ReadonlySet<string> } | { id: string; status: "error"; error: string };

export interface ExplorerState {
    /** "disconnected": the host has no active connection, so nothing was queried. */
    status: "idle" | "loading" | "disconnected" | "ready" | "error";
    environment: EnvironmentInfo | null;
    catalog: TableSummary[];
    /** Solutions to narrow the list to; empty when the environment has none or they could not be read. */
    solutions: SolutionSummary[];
    solutionsError: string | null;
    /** Null: all tables. */
    solution: SolutionFilter | null;
    query: string;
    filter: TableFilter;
    error: string | null;
    detail: DetailState;
    columnQuery: string;
    columnFilter: ColumnFilter;
    load(): Promise<void>;
    setQuery(query: string): void;
    setFilter(filter: TableFilter): void;
    /** Narrows the list to the tables of a solution (null: all tables). The tables of a solution are read once per load. */
    setSolution(id: string | null): Promise<void>;
    /** Picks a table and loads its metadata, once per table and load. */
    select(table: string): Promise<void>;
    setColumnQuery(query: string): void;
    setColumnFilter(filter: ColumnFilter): void;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export type ExplorerStore = ReturnType<typeof createExplorerStore>;

/** `cache`: where the last visit's tables and columns are kept, so they show before Dataverse answers. */
export function createExplorerStore(client: DataverseClient, details: TableDetails = createTableDetails(client), cache?: MetadataCache) {
    // Only the latest load and the latest pick may write their result; older, slower responses are dropped.
    let latestLoad = 0;
    let latestPick = 0;
    let latestSolutionPick = 0;
    let solutionTables = new Map<string, ReadonlySet<string>>();
    return createStore<ExplorerState>()((set, get) => ({
        status: "idle",
        environment: null,
        catalog: [],
        solutions: [],
        solutionsError: null,
        solution: null,
        query: "",
        filter: "all",
        error: null,
        detail: { status: "idle", table: null },
        columnQuery: "",
        columnFilter: "all",
        async load() {
            const thisLoad = ++latestLoad;
            const isStale = () => thisLoad !== latestLoad;
            details.clear(); // the connection may have changed
            solutionTables = new Map();
            latestSolutionPick++;
            set({ status: "loading", error: null, detail: { status: "idle", table: null }, solution: null });
            try {
                const environment = await client.getEnvironment();
                if (isStale()) return;
                if (!environment) {
                    set({ status: "disconnected", environment: null, catalog: [], solutions: [], solutionsError: null });
                    return;
                }
                const session = await cache?.open({ environmentUrl: environment.url, languageCode: details.languageCode });
                if (isStale()) return;
                details.attach(session ?? null);
                // What the last visit saw is shown while the fresh list is on its way; if that never comes, it stays.
                const saved = session?.catalog();
                if (saved) set({ status: "ready", environment, catalog: saved, solutions: [], solutionsError: null });
                try {
                    // The solutions only narrow the list, so not being able to read them must not hide the tables.
                    const [catalog, solutions] = await Promise.all([
                        loadTableCatalog(client, details.languageCode),
                        loadSolutions(client).then(
                            (items) => ({ items, error: null }),
                            (error: unknown) => ({ items: [] as SolutionSummary[], error: messageOf(error) }),
                        ),
                    ]);
                    if (isStale()) return;
                    session?.putCatalog(catalog);
                    set({ status: "ready", environment, catalog, solutions: solutions.items, solutionsError: solutions.error });
                } catch (error) {
                    if (!saved) throw error;
                }
            } catch (error) {
                if (isStale()) return;
                set({ status: "error", error: messageOf(error) });
            }
        },
        setQuery(query) {
            set({ query });
        },
        setFilter(filter) {
            set({ filter });
        },
        async setSolution(id) {
            const thisPick = ++latestSolutionPick;
            if (id === null) {
                set({ solution: null });
                return;
            }
            const cached = solutionTables.get(id);
            if (cached) {
                set({ solution: { id, status: "ready", tables: cached } });
                return;
            }
            set({ solution: { id, status: "loading" } });
            try {
                const tables = await loadSolutionTables(client, id, get().catalog);
                if (thisPick !== latestSolutionPick) return;
                solutionTables.set(id, tables);
                set({ solution: { id, status: "ready", tables } });
            } catch (error) {
                if (thisPick === latestSolutionPick) set({ solution: { id, status: "error", error: messageOf(error) } });
            }
        },
        async select(table) {
            const thisPick = ++latestPick;
            const generation = details.generation; // a reload in between starts a new generation; old results are dropped
            const isCurrent = () => thisPick === latestPick && generation === details.generation;
            // A new table starts with an empty column search, so a leftover query cannot hide its columns.
            const fresh = { columnQuery: "", columnFilter: "all" as const };
            const cached = details.peek(table);
            if (cached) {
                set({ ...fresh, detail: { status: "ready", table, data: cached } });
                return;
            }
            // The saved copy of the last visit is shown while the fresh one loads, and replaced only if it differs.
            const stored = details.stored(table);
            set({ ...fresh, detail: stored ? { status: "ready", table, data: stored } : { status: "loading", table } });
            try {
                const data = await details.get(table);
                if (isCurrent() && !(stored && JSON.stringify(stored) === JSON.stringify(data))) set({ detail: { status: "ready", table, data } });
            } catch (error) {
                if (isCurrent()) set({ detail: { status: "error", table, error: messageOf(error) } });
            }
        },
        setColumnQuery(columnQuery) {
            set({ columnQuery });
        },
        setColumnFilter(columnFilter) {
            set({ columnFilter });
        },
    }));
}

/**
 * Tables of the environment the explorer works with: intersect tables hidden, narrowed to the picked solution.
 * While the tables of the solution are loading or could not be read there are none, so counts never show the unfiltered numbers.
 */
function usableTables(state: Pick<ExplorerState, "catalog" | "solution">): TableSummary[] {
    const { solution } = state;
    if (solution && solution.status !== "ready") return [];
    return state.catalog.filter((t) => !t.isIntersect && (!solution || solution.tables.has(t.logicalName)));
}

/** Tables shown in the explorer: intersect tables hidden, solution, filter and search applied. */
export function visibleTables(state: Pick<ExplorerState, "catalog" | "solution" | "query" | "filter">): TableSummary[] {
    const base = usableTables(state).filter((t) => state.filter === "all" || t.isCustom);
    return searchTables(base, state.query);
}

export function tableCounts(state: Pick<ExplorerState, "catalog" | "solution">): { all: number; custom: number } {
    const usable = usableTables(state);
    return { all: usable.length, custom: usable.filter((t) => t.isCustom).length };
}

/** Columns shown in the columns tab: helper columns hidden, filter and search applied. */
export function visibleColumns(detail: TableDetail, state: Pick<ExplorerState, "columnQuery" | "columnFilter">): ColumnInfo[] {
    const lookupColumns = new Set(detail.lookups.map((l) => l.column));
    const base = detail.columns.filter((c) => {
        if (c.attributeOf) return false;
        if (state.columnFilter === "required") return isRequired(c);
        if (state.columnFilter === "lookups") return lookupColumns.has(c.logicalName);
        return true;
    });
    return searchColumns(base, state.columnQuery);
}
