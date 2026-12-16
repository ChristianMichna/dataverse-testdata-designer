import { useCallback, useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createExplorerStore } from "../app/explorerStore";
import { createPlanStore } from "../app/planStore";
import { createTableDetails } from "../app/tableDetails";
import type { DataverseClient, FileStore } from "../core/ports";
import { Canvas } from "./canvas/Canvas";
import { Dock } from "./components/Dock";
import { Explorer } from "./components/Explorer";
import { PlanBar } from "./components/PlanBar";
import { TopBar } from "./components/TopBar";
import { resolveTheme } from "./theme/themes";

export interface AppProps {
    client: DataverseClient;
    files: FileStore;
    hostMode: "light" | "dark";
}

export function App({ client, files, hostMode }: AppProps) {
    const { explorer, plan } = useMemo(() => {
        const details = createTableDetails(client);
        return { explorer: createExplorerStore(client, details), plan: createPlanStore(details, files) };
    }, [client, files]);
    const environment = useStore(explorer, (s) => s.environment);
    const catalog = useStore(explorer, (s) => s.catalog);
    const collectionName = useStore(plan, (s) => s.name);
    const displayName = useCallback((table: string) => catalog.find((t) => t.logicalName === table)?.displayName ?? table, [catalog]);

    useEffect(() => {
        void explorer.getState().load();
    }, [explorer]);

    // The fields tab follows the selected card.
    useEffect(
        () =>
            plan.subscribe((state, previous) => {
                if (state.selected === previous.selected || !state.selected) return;
                const table = state.scenario.nodes.find((n) => n.id === state.selected)?.table;
                if (table) void explorer.getState().select(table);
            }),
        [plan, explorer],
    );

    return (
        <div className="app" data-theme={resolveTheme(hostMode)}>
            <TopBar environment={environment} collectionName={collectionName} />
            <div className="workspace">
                <Explorer store={explorer} onAdd={(table) => void plan.getState().addTable(table)} />
                <div className="main-column">
                    <PlanBar store={plan} />
                    <Canvas store={plan} displayName={displayName} />
                    <Dock store={explorer} />
                </div>
            </div>
        </div>
    );
}
