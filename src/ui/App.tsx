import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { createExplorerStore } from "../app/explorerStore";
import { followSelection } from "../app/followSelection";
import { createPlanStore } from "../app/planStore";
import { createRunStore } from "../app/runStore";
import { createTableDetails } from "../app/tableDetails";
import { validateScenario } from "../core/plan";
import type { Clipboard, DataverseClient, DataverseWriter, FileStore } from "../core/ports";
import { Canvas } from "./canvas/Canvas";
import { cardLabels } from "./cardLabels";
import { Dock, type DockTab } from "./components/Dock";
import { Explorer } from "./components/Explorer";
import { CATALOGS, type Locale } from "./i18n";
import { MessagesProvider } from "./i18n/useMessages";
import { PlanBar } from "./components/PlanBar";
import { RunButton } from "./components/RunButton";
import { TopBar } from "./components/TopBar";
import { resolveTheme } from "./theme/themes";

export interface AppProps {
    client: DataverseClient;
    writer: DataverseWriter;
    files: FileStore;
    clipboard: Clipboard;
    hostMode: "light" | "dark";
    /** The language of all texts; the composition root picks it from the system language. */
    locale: Locale;
}

export function App({ client, writer, files, clipboard, hostMode, locale }: AppProps) {
    const { explorer, plan, run } = useMemo(() => {
        const details = createTableDetails(client);
        const plan = createPlanStore(details, files, CATALOGS[locale].defaults);
        return { explorer: createExplorerStore(client, details), plan, run: createRunStore(writer, plan) };
    }, [client, writer, files, locale]);
    const [tab, setTab] = useState<DockTab>("fields");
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
    const loaded = scenario.nodes.every((n) => n.table in tables);
    const labels = cardLabels(scenario, displayName);

    return (
        <MessagesProvider locale={locale}>
            <div className="app" data-theme={resolveTheme(hostMode)}>
                <TopBar environment={environment} collectionName={collectionName}>
                    <RunButton
                        plan={plan}
                        run={run}
                        environment={environment}
                        labels={labels}
                        ready={loaded && issues.length === 0}
                        onStarted={() => setTab("run")}
                    />
                </TopBar>
                <div className="workspace">
                    <Explorer store={explorer} onAdd={(table) => void plan.getState().addTable(table)} />
                    <div className="main-column">
                        <PlanBar store={plan} />
                        <Canvas store={plan} displayName={displayName} />
                        <Dock store={explorer} plan={plan} run={run} clipboard={clipboard} issues={issues} tab={tab} onTab={setTab} />
                    </div>
                </div>
            </div>
        </MessagesProvider>
    );
}
