/**
 * Explorer state: the table catalog of the connected environment, the search query and
 * the filter. Plain Zustand store without React, so it can run headless later (MCP).
 */
import { createStore } from "zustand/vanilla";
import { loadTableCatalog, searchTables, type TableSummary } from "../core/metadata";
import type { DataverseClient, EnvironmentInfo } from "../core/ports";

type TableFilter = "all" | "custom";

export interface ExplorerState {
    status: "idle" | "loading" | "ready" | "error";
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
    return createStore<ExplorerState>()((set) => ({
        status: "idle",
        environment: null,
        catalog: [],
        query: "",
        filter: "all",
        error: null,
        async load() {
            set({ status: "loading", error: null });
            try {
                const [environment, catalog] = await Promise.all([client.getEnvironment(), loadTableCatalog(client)]);
                set({ status: "ready", environment, catalog });
            } catch (error) {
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
