/**
 * Explorer state: the table catalog of the connected environment, search and filter, and
 * the table picked for the fields tab with its metadata. Plain Zustand store without React,
 * so it can run headless later (MCP).
 */
import { createStore } from "zustand/vanilla";
import {
    isRequired,
    loadTableCatalog,
    loadTableDetail,
    searchColumns,
    searchTables,
    type ColumnInfo,
    type TableDetail,
    type TableSummary,
} from "../core/metadata";
import type { DataverseClient, EnvironmentInfo } from "../core/ports";

type TableFilter = "all" | "custom";
type ColumnFilter = "all" | "required" | "lookups";

/** Metadata of the picked table. `table` says which table the status belongs to. */
type DetailState =
    | { status: "idle"; table: null }
    | { status: "loading"; table: string }
    | { status: "ready"; table: string; data: TableDetail }
    | { status: "error"; table: string; error: string };

export interface ExplorerState {
    /** "disconnected": the host has no active connection, so nothing was queried. */
    status: "idle" | "loading" | "disconnected" | "ready" | "error";
    environment: EnvironmentInfo | null;
    catalog: TableSummary[];
    query: string;
    filter: TableFilter;
    error: string | null;
    detail: DetailState;
    columnQuery: string;
    columnFilter: ColumnFilter;
    load(): Promise<void>;
    setQuery(query: string): void;
    setFilter(filter: TableFilter): void;
    /** Picks a table and loads its metadata, once per table and load. */
    select(table: string): Promise<void>;
    setColumnQuery(query: string): void;
    setColumnFilter(filter: ColumnFilter): void;
}

export type ExplorerStore = ReturnType<typeof createExplorerStore>;

export function createExplorerStore(client: DataverseClient) {
    // Only the latest load and the latest pick may write their result; older, slower responses are dropped.
    let latestLoad = 0;
    let latestPick = 0;
    // Table metadata of the current environment. Cleared on every load, because the connection may have changed.
    let details = new Map<string, TableDetail>();
    return createStore<ExplorerState>()((set) => ({
        status: "idle",
        environment: null,
        catalog: [],
        query: "",
        filter: "all",
        error: null,
        detail: { status: "idle", table: null },
        columnQuery: "",
        columnFilter: "all",
        async load() {
            const thisLoad = ++latestLoad;
            const isStale = () => thisLoad !== latestLoad;
            details = new Map();
            set({ status: "loading", error: null, detail: { status: "idle", table: null } });
            try {
                const environment = await client.getEnvironment();
                if (isStale()) return;
                if (!environment) {
                    set({ status: "disconnected", environment: null, catalog: [] });
                    return;
                }
                const catalog = await loadTableCatalog(client);
                if (isStale()) return;
                set({ status: "ready", environment, catalog });
            } catch (error) {
                if (isStale()) return;
                set({ status: "error", error: error instanceof Error ? error.message : String(error) });
            }
        },
        setQuery(query) {
            set({ query });
        },
        setFilter(filter) {
            set({ filter });
        },
        async select(table) {
            const thisPick = ++latestPick;
            const cache = details; // a reload in between replaces the cache; results for the old one are dropped
            const isCurrent = () => thisPick === latestPick && cache === details;
            // A new table starts with an empty column search, so a leftover query cannot hide its columns.
            const fresh = { columnQuery: "", columnFilter: "all" as const };
            const cached = cache.get(table);
            if (cached) {
                set({ ...fresh, detail: { status: "ready", table, data: cached } });
                return;
            }
            set({ ...fresh, detail: { status: "loading", table } });
            try {
                const data = await loadTableDetail(client, table);
                cache.set(table, data);
                if (isCurrent()) set({ detail: { status: "ready", table, data } });
            } catch (error) {
                if (isCurrent()) set({ detail: { status: "error", table, error: error instanceof Error ? error.message : String(error) } });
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

/** Tables shown in the explorer: intersect tables hidden, filter and search applied. */
export function visibleTables(state: Pick<ExplorerState, "catalog" | "query" | "filter">): TableSummary[] {
    const base = state.catalog.filter((t) => !t.isIntersect && (state.filter === "all" || t.isCustom));
    return searchTables(base, state.query);
}

export function tableCounts(catalog: readonly TableSummary[]): { all: number; custom: number } {
    const usable = catalog.filter((t) => !t.isIntersect);
    return { all: usable.length, custom: usable.filter((t) => t.isCustom).length };
}

/** Columns shown in the fields tab: helper columns hidden, filter and search applied. */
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
