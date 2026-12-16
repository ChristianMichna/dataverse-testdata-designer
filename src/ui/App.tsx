import { useCallback, useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createExplorerStore } from "../app/explorerStore";
import { followSelection } from "../app/followSelection";
import { createPlanStore } from "../app/planStore";
import { createTableDetails } from "../app/tableDetails";
import { validateScenario } from "../core/plan";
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

    useEffect(() => followSelection(plan, explorer), [plan, explorer]);

    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const failedTables = useStore(plan, (s) => s.failedTables);
    const issues = useMemo(() => validateScenario(scenario, tables, failedTables), [scenario, tables, failedTables]);

    return (
        <div className="app" data-theme={resolveTheme(hostMode)}>
            <TopBar environment={environment} collectionName={collectionName} />
            <div className="workspace">
                <Explorer store={explorer} onAdd={(table) => void plan.getState().addTable(table)} />
                <div className="main-column">
                    <PlanBar store={plan} />
                    <Canvas store={plan} displayName={displayName} />
                    <Dock store={explorer} plan={plan} issues={issues} />
                </div>
            </div>
        </div>
    );
}
