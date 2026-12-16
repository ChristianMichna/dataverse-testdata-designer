import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useStore } from "zustand";
import { createAgentSession } from "../app/agentSession";
import { createLibraryStore } from "../app/libraryStore";
import { createExplorerStore } from "../app/explorerStore";
import { DOCK_HEIGHT, EXPLORER_WIDTH, createLayoutStore } from "../app/layoutStore";
import { followSelection } from "../app/followSelection";
import { createPlanStore } from "../app/planStore";
import { createRunLogStore } from "../app/runLogStore";
import { createRunStore } from "../app/runStore";
import { createTableDetails } from "../app/tableDetails";
import { validateScenario } from "../core/plan";
import type { Clipboard, DataverseClient, DataverseWriter, FileStore, InvocationHost, Preferences } from "../core/ports";
import { AgentBanner } from "./components/AgentBanner";
import { Canvas } from "./canvas/Canvas";
import { cardLabels } from "./cardLabels";
import { Dock, type DockTab } from "./components/Dock";
import { Explorer } from "./components/Explorer";
import { CATALOGS, type Locale } from "./i18n";
import { MessagesProvider } from "./i18n/useMessages";
import { PlanBar } from "./components/PlanBar";
import { RunButton } from "./components/RunButton";
import { Splitter } from "./components/Splitter";
import { TopBar } from "./components/TopBar";
import { resolveTheme } from "./theme/themes";

export interface AppProps {
    client: DataverseClient;
    writer: DataverseWriter;
    files: FileStore;
    clipboard: Clipboard;
    /** Where the sizes of the work areas and the run log are remembered; without it they start empty every time. */
    preferences?: Preferences;
    /** How an AI agent launched the tool; stays the same for the life of the window. */
    invocation: InvocationHost;
    hostMode: "light" | "dark";
    /** The language of all texts; the composition root picks it (English unless the user saved another). */
    locale: Locale;
}

/** Room the rest of the window keeps: the canvas beside the explorer, and above the dock the plan bar and a strip of canvas. */
const MAIN_COLUMN_MIN_WIDTH = 320;
const MAIN_COLUMN_RESERVE = 200;

export function App({ client, writer, files, clipboard, preferences, invocation, hostMode, locale }: AppProps) {
    const { explorer, plan, run, log, library, agent, layout } = useMemo(() => {
        const details = createTableDetails(client, CATALOGS[locale].languageCode);
        const plan = createPlanStore(details, files, CATALOGS[locale].defaults);
        const run = createRunStore(writer, plan);
        // The log follows the run store from here on, so it is created before the agent session that waits for it.
        const log = createRunLogStore({ preferences, client, run });
        const library = createLibraryStore({ preferences, plan, files, defaults: CATALOGS[locale].defaults });
        return {
            library,
            explorer: createExplorerStore(client, CATALOGS[locale].languageCode, details),
            layout: createLayoutStore(preferences),
            plan,
            run,
            log,
            agent: createAgentSession({ host: invocation, plan, run, log, client, now: () => new Date() }),
        };
    }, [client, writer, files, invocation, locale, preferences]);
    const explorerWidth = useStore(layout, (s) => s.explorerWidth);
    const dockHeight = useStore(layout, (s) => s.dockHeight);
    const [tab, setTab] = useState<DockTab>("fields");
    const environment = useStore(explorer, (s) => s.environment);
    const catalog = useStore(explorer, (s) => s.catalog);
    const collectionName = useStore(plan, (s) => s.name);
    const displayName = useCallback((table: string) => catalog.find((t) => t.logicalName === table)?.displayName ?? table, [catalog]);

    useEffect(() => {
        void explorer.getState().load();
    }, [explorer]);

    useEffect(() => {
        void layout.getState().restore();
        return () => layout.getState().flush();
    }, [layout]);

    useEffect(() => {
        void log.getState().load();
    }, [log]);

    useEffect(() => {
        void library.getState().load({ quiet: true });
    }, [library]);

    // Ctrl+S (Cmd+S on a Mac) saves the plan to the library.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
                event.preventDefault();
                if (event.repeat) return;
                // A name still being typed is committed when its field loses focus; save after that, not before.
                if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
                void library.getState().saveCurrent();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [library]);

    useEffect(() => followSelection(plan, explorer), [plan, explorer]);

    useEffect(() => {
        void agent.getState().open();
    }, [agent]);

    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const failedTables = useStore(plan, (s) => s.failedTables);
    const issues = useMemo(() => validateScenario(scenario, tables, failedTables), [scenario, tables, failedTables]);
    const loaded = scenario.nodes.every((n) => n.table in tables);
    const labels = cardLabels(scenario, displayName);
    const layoutLabels = CATALOGS[locale].layout;

    return (
        <MessagesProvider locale={locale}>
            <div className="app" data-theme={resolveTheme(hostMode)}>
                <TopBar environment={environment} collectionName={collectionName}>
                    <RunButton
                        plan={plan}
                        run={run}
                        environment={environment}
                        labels={labels}
                        displayName={displayName}
                        ready={loaded && issues.length === 0}
                        onStarted={() => setTab("run")}
                    />
                </TopBar>
                <div className="workspace" style={{ "--explorer-width": `${explorerWidth}px` } as CSSProperties}>
                    <Explorer store={explorer} onAdd={(table) => void plan.getState().addTable(table)} />
                    <Splitter
                        label={layoutLabels.explorerEdge}
                        orientation="vertical"
                        area="before"
                        value={explorerWidth}
                        min={EXPLORER_WIDTH.min}
                        max={EXPLORER_WIDTH.max}
                        reserve={MAIN_COLUMN_MIN_WIDTH}
                        onChange={(w) => layout.getState().setExplorerWidth(w)}
                        onReset={() => layout.getState().resetExplorerWidth()}
                    />
                    <div className="main-column" style={{ "--dock-height": `${dockHeight}px` } as CSSProperties}>
                        <div>
                            <AgentBanner session={agent} />
                            <PlanBar store={plan} library={library} />
                        </div>
                        <Canvas store={plan} displayName={displayName} />
                        <Splitter
                            label={layoutLabels.dockEdge}
                            orientation="horizontal"
                            area="after"
                            value={dockHeight}
                            min={DOCK_HEIGHT.min}
                            max={DOCK_HEIGHT.max}
                            reserve={MAIN_COLUMN_RESERVE}
                            onChange={(h) => layout.getState().setDockHeight(h)}
                            onReset={() => layout.getState().resetDockHeight()}
                        />
                        <Dock
                            store={explorer}
                            plan={plan}
                            run={run}
                            log={log}
                            library={library}
                            clipboard={clipboard}
                            issues={issues}
                            tab={tab}
                            onTab={setTab}
                        />
                    </div>
                </div>
            </div>
        </MessagesProvider>
    );
}
