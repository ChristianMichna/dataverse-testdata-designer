/**
 * Explorer state: the table catalog of the connected environment, the search query and
 * the filter. Plain Zustand store without React, so it can run headless later (MCP).
 */
import { createStore } from "zustand/vanilla";
import { loadTableCatalog, searchTables, type TableSummary } from "../core/metadata";
import type { DataverseClient, EnvironmentInfo } from "../core/ports";

type TableFilter = "all" | "custom";

export interface ExplorerState {
    /** "disconnected": the host has no active connection, so nothing was queried. */
    status: "idle" | "loading" | "disconnected" | "ready" | "error";
    environment: EnvironmentInfo | null;
    catalog: TableSummary[];
    query: string;
    filter: TableFilter;
    error: string | null;
    load(): Promise<void>;
    setQuery(query: string): void;
    setFilter(filter: TableFilter): void;
}

export type ExplorerStore = ReturnType<typeof createExplorerStore>;

export function createExplorerStore(client: DataverseClient) {
    // Only the latest load may write its result; an older, slower response is dropped.
    let latestLoad = 0;
    return createStore<ExplorerState>()((set) => ({
        status: "idle",
        environment: null,
        catalog: [],
        query: "",
        filter: "all",
        error: null,
        async load() {
            const thisLoad = ++latestLoad;
            const isStale = () => thisLoad !== latestLoad;
            set({ status: "loading", error: null });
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
