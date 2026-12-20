import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useStore } from "zustand";
import { createAgentSession } from "../app/agentSession";
import { createLibraryStore } from "../app/libraryStore";
import { createExplorerStore } from "../app/explorerStore";
import { createMetadataCache } from "../app/metadataCache";
import { DOCK_HEIGHT, EXPLORER_WIDTH, INSPECTOR_WIDTH, createLayoutStore } from "../app/layoutStore";
import { DOCK_BAR_HEIGHT, DOCK_LEAVES, freeInsets } from "../app/floatingLayout";
import { EXPLORER_DEFAULTS, INSPECTOR_DEFAULTS, areaModes, dockHeightFor, headerStacked, sideWidth } from "../app/responsive";
import { followSelection } from "../app/followSelection";
import { createPlanStore } from "../app/planStore";
import { createRunLogStore } from "../app/runLogStore";
import { createCleanupStore } from "../app/cleanupStore";
import { createDeriveStore } from "../app/deriveStore";
import { createRunStore } from "../app/runStore";
import { createTableDetails } from "../app/tableDetails";
import { DEFAULT_LOCALE, validateScenario } from "../core/plan";
import type { Clipboard, DataverseClient, DataverseWriter, FileStore, InvocationHost, Preferences } from "../core/ports";
import { AgentBanner } from "./components/AgentBanner";
import { Canvas } from "./canvas/Canvas";
import { CommandPalette, type PaletteAreas } from "./components/CommandPalette";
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
import { useOverlays } from "./useOverlays";
import { useElementSize } from "./useElementSize";
import { useHeaderReserve } from "./useHeaderReserve";
import { TopBar } from "./components/TopBar";
import { isDark, themeFor, type Appearance } from "./theme/themes";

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
        const cleanup = createCleanupStore(writer, run);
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
            cleanup,
            derive: createDeriveStore(client, details, plan),
            log,
            agent: createAgentSession({ host: invocation, plan, run, cleanup, log, client, now: () => new Date() }),
        };
    }, [client, writer, files, invocation, initialLocale, preferences]);
    const explorerWidth = useStore(layout, (s) => s.explorerWidth);
    const dockHeight = useStore(layout, (s) => s.dockHeight);
    const explorerOpen = useStore(layout, (s) => s.explorerOpen);
    const dockOpen = useStore(layout, (s) => s.dockOpen);
    const inspectorWidth = useStore(layout, (s) => s.inspectorWidth);
    const inspectorOpen = useStore(layout, (s) => s.inspectorOpen);
    const overlay = useStore(layout, (s) => s.overlay);
    const appRoot = useRef<HTMLDivElement>(null);
    useHeaderReserve(appRoot);
    const workspace = useRef<HTMLDivElement>(null);
    const workspaceSize = useElementSize(workspace);
    const [tab, setTab] = useState<DockTab>("columns");
    const [paletteOpen, setPaletteOpen] = useState(false);
    const paletteIsOpen = useRef(false);
    useEffect(() => {
        paletteIsOpen.current = paletteOpen;
    }, [paletteOpen]);
    // How the canvas tidies up (and fits the view); the command palette runs it.
    const tidyCanvas = useRef<(() => void) | null>(null);
    const onTidyReady = useCallback((tidy: (() => void) | null) => {
        tidyCanvas.current = tidy;
    }, []);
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

    // A window too narrow for the side areas turns them into rails, and they open as a flyout (explorer) or drawer (inspector)
    // over the canvas. That is derived from the window's size and never saved: what the user collapsed or resized in a wide
    // window stays as it is, and comes back when the window does. Unknown width (no layout yet) docks everything.
    const windowWidth = workspaceSize?.width ?? null;
    const modes = areaModes(windowWidth);
    const flyout = modes.explorer === "flyout";
    const drawer = modes.inspector === "drawer";
    const explorerShown = flyout ? overlay === "explorer" : explorerOpen;
    const inspectorShown = drawer ? overlay === "inspector" : inspectorOpen;
    const explorerPx = sideWidth(explorerWidth, windowWidth, EXPLORER_DEFAULTS);
    const inspectorPx = sideWidth(inspectorWidth, windowWidth, INSPECTOR_DEFAULTS);
    const dockPx = dockHeightFor(dockHeight, DOCK_HEIGHT.initial, workspaceSize?.height ?? null);
    /** The width of the grid column of each side area: a rail while it is collapsed or an overlay. */
    const explorerColumn = explorerOpen && !flyout ? explorerPx : RAIL_WIDTH;
    const inspectorColumn = inspectorOpen && !drawer ? inspectorPx : RAIL_WIDTH;
    // The canvas runs under the panels; this is what they cover, so cards are fitted and kept in view in the free rectangle.
    const stacked = headerStacked(windowWidth);
    const dockRoom = workspaceSize ? workspaceSize.height - DOCK_LEAVES : Infinity;
    const drawerCover = drawer && overlay === "inspector" ? inspectorPx : 0;
    const insets = useMemo(
        () =>
            freeInsets({
                stacked,
                explorerColumn,
                inspectorColumn,
                dockHeight: dockOpen ? Math.max(DOCK_BAR_HEIGHT, Math.min(dockPx, dockRoom)) : DOCK_BAR_HEIGHT,
                drawerCover,
            }),
        [stacked, explorerColumn, inspectorColumn, dockOpen, dockPx, dockRoom, drawerCover],
    );

    const { showOverlay, toggleOverlay } = useOverlays(layout, overlay, flyout, drawer);

    // What hides or shows an area: the panel, or in a narrow window the flyout and the drawer. Shortcuts and the command palette share it.
    const toggles = useMemo(
        () => ({
            toggleExplorer: () => (flyout ? toggleOverlay("explorer") : layout.getState().setExplorerOpen(!layout.getState().explorerOpen)),
            toggleInspector: () => (drawer ? toggleOverlay("inspector") : layout.getState().setInspectorOpen(!layout.getState().inspectorOpen)),
            toggleDock: () => layout.getState().setDockOpen(!layout.getState().dockOpen),
        }),
        [layout, flyout, drawer, toggleOverlay],
    );

    // Ctrl+B hides or shows the table explorer, Ctrl+J the bottom area, Ctrl+Alt+B the inspector (Cmd on a Mac), as in VS Code.
    // In a narrow window the first and the last open and close the flyout and the drawer instead.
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
            if (key === "b") toggles.toggleExplorer();
            else if (key === "alt-b") toggles.toggleInspector();
            else toggles.toggleDock();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [toggles]);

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

    // Ctrl+K (Cmd+K on a Mac) opens the command palette, and closes it again.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
            // The browser would focus its address bar. A press while the palette is open closes it; behind another dialog it stays away.
            event.preventDefault();
            if (event.repeat) return;
            if (paletteIsOpen.current) setPaletteOpen(false);
            else if (!dialogOpen()) setPaletteOpen(true);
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
    const scenarioLocale = scenario.locale ?? DEFAULT_LOCALE;
    const tables = useStore(plan, (s) => s.tables);
    const failedTables = useStore(plan, (s) => s.failedTables);
    const issues = useMemo(() => validateScenario(scenario, tables, failedTables), [scenario, tables, failedTables]);
    const loaded = scenario.nodes.every((n) => n.table in tables);
    const labels = cardLabels(scenario, displayName);
    const layoutLabels = CATALOGS[locale].layout;
    const paletteAreas = useMemo<PaletteAreas>(
        () => ({
            ...toggles,
            tidy: () => tidyCanvas.current?.(),
            openTab: (next) => {
                setTab(next);
                layout.getState().setDockOpen(true);
            },
        }),
        [layout, toggles],
    );

    /** A host without settings (or an older PPTB) simply does not remember the choice. */
    const remember = (key: string, value: string) =>
        void Promise.resolve()
            .then(() => preferences?.set(key, value))
            .catch(() => undefined);

    return (
        <MessagesProvider locale={locale}>
            <div ref={appRoot} className="app" data-theme={themeFor(appearance, hostMode)}>
                <TopBar environment={environment}>
                    <Settings
                        locale={locale}
                        onLocale={(next) => {
                            setLocale(next);
                            remember("language", next);
                        }}
                        dark={isDark(appearance, hostMode)}
                        dataLocale={scenarioLocale}
                        onDataLocale={(code) => plan.getState().setLocale(code)}
                        onDark={(dark) => {
                            const next = dark ? "dark" : "light";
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
                    ref={workspace}
                    className="workspace"
                    data-header={stacked ? "stacked" : "inline"}
                    style={
                        {
                            "--explorer-width": `${explorerColumn}px`,
                            "--explorer-flyout-width": `${explorerPx}px`,
                            "--inspector-width": `${inspectorColumn}px`,
                            "--drawer-width": `${inspectorPx}px`,
                            "--dock-height": dockOpen ? `${dockPx}px` : "var(--dock-bar-height)",
                        } as CSSProperties
                    }
                >
                    <Explorer
                        store={explorer}
                        onAdd={(table) => void plan.getState().addTable(table)}
                        open={explorerShown}
                        flyout={flyout}
                        onToggle={() => (flyout ? toggleOverlay("explorer") : layout.getState().setExplorerOpen(!explorerOpen))}
                        onDragFinished={() => layout.getState().closeOverlay()}
                    />
                    {explorerOpen && !flyout && (
                        <Splitter
                            className="splitter-left"
                            label={layoutLabels.explorerEdge}
                            orientation="vertical"
                            area="before"
                            value={explorerPx}
                            min={EXPLORER_WIDTH.min}
                            max={EXPLORER_WIDTH.max}
                            reserve={MAIN_COLUMN_MIN_WIDTH + inspectorColumn}
                            onChange={(w) => layout.getState().setExplorerWidth(w)}
                            onReset={() => layout.getState().resetExplorerWidth()}
                        />
                    )}
                    {/* The order here is the tab order: tables, canvas, inspector, then the bottom area. CSS places the areas (see .workspace). */}
                    <div className="main-head">
                        <AgentBanner session={agent} />
                        <PlanBar
                            store={plan}
                            library={library}
                            derive={derive}
                            details={details}
                            catalog={catalog}
                            displayName={displayName}
                            clipboard={clipboard}
                        />
                    </div>
                    <Canvas
                        store={plan}
                        displayName={displayName}
                        // A click on a card opens the drawer, unless the user collapsed the inspector on purpose.
                        onCardOpen={() => drawer && inspectorOpen && showOverlay("inspector", false)}
                        onEmptyClick={() => layout.getState().closeOverlay()}
                        insets={insets}
                        drawerOpen={drawerCover > 0}
                        onTidyReady={onTidyReady}
                        onOpenPalette={() => setPaletteOpen(true)}
                    />
                    {inspectorOpen && !drawer && (
                        <Splitter
                            className="splitter-right"
                            label={layoutLabels.inspectorEdge}
                            orientation="vertical"
                            area="after"
                            value={inspectorPx}
                            min={INSPECTOR_WIDTH.min}
                            max={INSPECTOR_WIDTH.max}
                            reserve={MAIN_COLUMN_MIN_WIDTH + explorerColumn}
                            onChange={(w) => layout.getState().setInspectorWidth(w)}
                            onReset={() => layout.getState().resetInspectorWidth()}
                        />
                    )}
                    <Inspector
                        plan={plan}
                        labels={labels}
                        displayName={displayName}
                        open={inspectorShown}
                        drawer={drawer}
                        onToggle={() => (drawer ? toggleOverlay("inspector") : layout.getState().setInspectorOpen(!inspectorOpen))}
                    />
                    {dockOpen && (
                        <Splitter
                            className="splitter-dock"
                            label={layoutLabels.dockEdge}
                            orientation="horizontal"
                            area="after"
                            value={dockPx}
                            min={DOCK_HEIGHT.min}
                            max={DOCK_HEIGHT.max}
                            reserve={MAIN_COLUMN_RESERVE}
                            onChange={(h) => layout.getState().setDockHeight(h)}
                            onReset={() => layout.getState().resetDockHeight()}
                        />
                    )}
                    <CommandPalette
                        plan={plan}
                        library={library}
                        catalog={catalog}
                        labels={labels}
                        areas={paletteAreas}
                        open={paletteOpen}
                        onClose={() => setPaletteOpen(false)}
                    />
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
