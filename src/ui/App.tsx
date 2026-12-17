import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useStore } from "zustand";
import { createAgentSession } from "../app/agentSession";
import { createLibraryStore } from "../app/libraryStore";
import { createExplorerStore } from "../app/explorerStore";
import { createMetadataCache } from "../app/metadataCache";
import { DOCK_HEIGHT, EXPLORER_WIDTH, INSPECTOR_WIDTH, createLayoutStore } from "../app/layoutStore";
import { followSelection } from "../app/followSelection";
import { createPlanStore } from "../app/planStore";
import { createRunLogStore } from "../app/runLogStore";
import { createCleanupStore } from "../app/cleanupStore";
import { createDeriveStore } from "../app/deriveStore";
import { createRunStore } from "../app/runStore";
import { createTableDetails } from "../app/tableDetails";
import { validateScenario } from "../core/plan";
import type { Clipboard, DataverseClient, DataverseWriter, FileStore, InvocationHost, Preferences } from "../core/ports";
import { AgentBanner } from "./components/AgentBanner";
import { Canvas } from "./canvas/Canvas";
import { cardLabels } from "./cardLabels";
import { Dock, type DockTab } from "./components/Dock";
import { Explorer } from "./components/Explorer";
import { Inspector } from "./components/Inspector";
import { CATALOGS, type Locale } from "./i18n";
import { MessagesProvider } from "./i18n/useMessages";
import { PlanBar } from "./components/PlanBar";
import { Settings } from "./components/Settings";
import { RunButton } from "./components/RunButton";
import { Splitter } from "./components/Splitter";
import { dialogOpen } from "./dialogOpen";
import { cycleArea } from "./focusAreas";
import { TopBar } from "./components/TopBar";
import { themeFor, type Appearance } from "./theme/themes";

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
    /** The language the window starts in; the composition root picks it (English unless the user saved another). */
    locale: Locale;
    /** Light, dark or like the host, as the user saved it; "auto" without a choice. */
    appearance?: Appearance;
}

/** Room the rest of the window keeps: the canvas beside the explorer, and above the dock the plan bar and a strip of canvas. */
const MAIN_COLUMN_MIN_WIDTH = 320;
/** The width of a collapsed side area (the CSS variable `--rail-width`). */
const RAIL_WIDTH = 36;
const MAIN_COLUMN_RESERVE = 200;

export function App({
    client,
    writer,
    files,
    clipboard,
    preferences,
    invocation,
    hostMode,
    locale: initialLocale,
    appearance: initialAppearance = "auto",
}: AppProps) {
    const [locale, setLocale] = useState(initialLocale);
    const [appearance, setAppearance] = useState(initialAppearance);
    const { details, explorer, metadata, plan, run, cleanup, derive, log, library, agent, layout } = useMemo(() => {
        // Only the start language counts here: a later change moves the names over (see the effect below), the plan stays.
        const details = createTableDetails(client, CATALOGS[initialLocale].languageCode);
        const metadata = preferences && createMetadataCache(preferences);
        const plan = createPlanStore(details, files, CATALOGS[initialLocale].defaults);
        const run = createRunStore(writer, plan, undefined, client);
        // The log follows the run store from here on, so it is created before the agent session that waits for it.
        const log = createRunLogStore({ preferences, client, run });
        const library = createLibraryStore({ preferences, plan, files, defaults: CATALOGS[initialLocale].defaults });
        return {
            library,
            details,
            explorer: createExplorerStore(client, details, metadata),
            metadata,
            layout: createLayoutStore(preferences),
            plan,
            run,
            cleanup: createCleanupStore(writer, run),
            derive: createDeriveStore(client, details, plan),
            log,
            agent: createAgentSession({ host: invocation, plan, run, log, client, now: () => new Date() }),
        };
    }, [client, writer, files, invocation, initialLocale, preferences]);
    const explorerWidth = useStore(layout, (s) => s.explorerWidth);
    const dockHeight = useStore(layout, (s) => s.dockHeight);
    const explorerOpen = useStore(layout, (s) => s.explorerOpen);
    const dockOpen = useStore(layout, (s) => s.dockOpen);
    const inspectorWidth = useStore(layout, (s) => s.inspectorWidth);
    const inspectorOpen = useStore(layout, (s) => s.inspectorOpen);
    const [tab, setTab] = useState<DockTab>("columns");
    const environment = useStore(explorer, (s) => s.environment);
    const catalog = useStore(explorer, (s) => s.catalog);
    const displayName = useCallback((table: string) => catalog.find((t) => t.logicalName === table)?.displayName ?? table, [catalog]);

    useEffect(() => {
        void explorer.getState().load();
    }, [explorer]);

    // A language change keeps the plan and reads every table name again in the new language.
    useEffect(() => {
        document.documentElement.lang = locale;
        const code = CATALOGS[locale].languageCode;
        if (details.languageCode === code) return;
        details.setLanguage(code);
        plan.getState().setDefaults(CATALOGS[locale].defaults);
        // The explorer starts over first: it clears the shared cache, which the refresh then fills.
        void explorer.getState().load();
        void plan.getState().refreshTables();
    }, [locale, details, plan, explorer]);

    // A table read a moment ago is saved on its delay; a window that closes sooner must not lose it.
    useEffect(() => () => void metadata?.flush(), [metadata]);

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

    // Ctrl+B hides or shows the table explorer, Ctrl+J the bottom area, Ctrl+Alt+B the inspector (Cmd on a Mac), as in VS Code.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.shiftKey) return;
            // With Alt held a Mac types another character for B, so the key's place counts, not its letter.
            const key = event.altKey ? (event.code === "KeyB" ? "alt-b" : "") : event.key.toLowerCase();
            if (key !== "b" && key !== "j" && key !== "alt-b") return;
            // Behind an open dialog the layout is not the user's business.
            if (dialogOpen()) return;
            // The browser's own shortcut stays away even when the key is held; only the first press toggles.
            event.preventDefault();
            if (event.repeat) return;
            const state = layout.getState();
            if (key === "b") state.setExplorerOpen(!state.explorerOpen);
            else if (key === "alt-b") state.setInspectorOpen(!state.inspectorOpen);
            else state.setDockOpen(!state.dockOpen);
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [layout]);

    // F6 moves the keyboard focus to the next area (tables, canvas, inspector, bottom area), Shift+F6 to the previous one.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "F6" || event.ctrlKey || event.metaKey || event.altKey || dialogOpen()) return;
            event.preventDefault();
            cycleArea(event.shiftKey ? -1 : 1);
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, []);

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

    /** A host without settings (or an older PPTB) simply does not remember the choice. */
    const remember = (key: string, value: string) =>
        void Promise.resolve()
            .then(() => preferences?.set(key, value))
            .catch(() => undefined);

    return (
        <MessagesProvider locale={locale}>
            <div className="app" data-theme={themeFor(appearance, hostMode)}>
                <TopBar environment={environment}>
                    <Settings
                        locale={locale}
                        onLocale={(next) => {
                            setLocale(next);
                            remember("language", next);
                        }}
                        appearance={appearance}
                        onAppearance={(next) => {
                            setAppearance(next);
                            remember("appearance", next);
                        }}
                    />
                    <RunButton
                        plan={plan}
                        run={run}
                        environment={environment}
                        labels={labels}
                        displayName={displayName}
                        problems={issues.length}
                        loaded={loaded}
                        clipboard={clipboard}
                        onShowProblems={() => {
                            setTab("problems");
                            layout.getState().setDockOpen(true);
                        }}
                        onStarted={() => {
                            setTab("run");
                            layout.getState().setDockOpen(true);
                        }}
                    />
                </TopBar>
                <div
                    className="workspace"
                    style={
                        {
                            "--explorer-width": explorerOpen ? `${explorerWidth}px` : "var(--rail-width)",
                            "--inspector-width": inspectorOpen ? `${inspectorWidth}px` : "var(--rail-width)",
                            "--dock-height": dockOpen ? `${dockHeight}px` : "var(--dock-bar-height)",
                        } as CSSProperties
                    }
                >
                    <Explorer
                        store={explorer}
                        onAdd={(table) => void plan.getState().addTable(table)}
                        open={explorerOpen}
                        onToggle={() => layout.getState().setExplorerOpen(!explorerOpen)}
                    />
                    {explorerOpen && (
                        <Splitter
                            className="splitter-left"
                            label={layoutLabels.explorerEdge}
                            orientation="vertical"
                            area="before"
                            value={explorerWidth}
                            min={EXPLORER_WIDTH.min}
                            max={EXPLORER_WIDTH.max}
                            reserve={MAIN_COLUMN_MIN_WIDTH + (inspectorOpen ? inspectorWidth : RAIL_WIDTH)}
                            onChange={(w) => layout.getState().setExplorerWidth(w)}
                            onReset={() => layout.getState().resetExplorerWidth()}
                        />
                    )}
                    {/* The order here is the tab order: tables, canvas, inspector, then the bottom area. CSS places the areas (see .workspace). */}
                    <div className="main-head">
                        <AgentBanner session={agent} />
                        <PlanBar store={plan} library={library} derive={derive} details={details} catalog={catalog} />
                    </div>
                    <Canvas store={plan} displayName={displayName} />
                    {inspectorOpen && (
                        <Splitter
                            className="splitter-right"
                            label={layoutLabels.inspectorEdge}
                            orientation="vertical"
                            area="after"
                            value={inspectorWidth}
                            min={INSPECTOR_WIDTH.min}
                            max={INSPECTOR_WIDTH.max}
                            reserve={MAIN_COLUMN_MIN_WIDTH + (explorerOpen ? explorerWidth : RAIL_WIDTH)}
                            onChange={(w) => layout.getState().setInspectorWidth(w)}
                            onReset={() => layout.getState().resetInspectorWidth()}
                        />
                    )}
                    <Inspector
                        plan={plan}
                        labels={labels}
                        displayName={displayName}
                        open={inspectorOpen}
                        onToggle={() => layout.getState().setInspectorOpen(!inspectorOpen)}
                    />
                    {dockOpen && (
                        <Splitter
                            className="splitter-dock"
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
                    )}
                    <Dock
                        store={explorer}
                        plan={plan}
                        run={run}
                        cleanup={cleanup}
                        environment={environment}
                        log={log}
                        library={library}
                        clipboard={clipboard}
                        issues={issues}
                        tab={tab}
                        onTab={(next) => {
                            setTab(next);
                            layout.getState().setDockOpen(true);
                        }}
                        open={dockOpen}
                        onToggle={() => layout.getState().setDockOpen(!dockOpen)}
                    />
                </div>
            </div>
        </MessagesProvider>
    );
}
