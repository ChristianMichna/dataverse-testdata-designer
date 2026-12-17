import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import { createAgentSession } from "../app/agentSession";
import { createLibraryStore } from "../app/libraryStore";
import { createExplorerStore } from "../app/explorerStore";
import { DOCK_HEIGHT, EXPLORER_WIDTH, INSPECTOR_WIDTH, createLayoutStore, type OverlayArea } from "../app/layoutStore";
import { EXPLORER_DEFAULTS, INSPECTOR_DEFAULTS, areaModes, dockHeightFor, sideWidth } from "../app/responsive";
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
import { Inspector } from "./components/Inspector";
import { CATALOGS, type Locale } from "./i18n";
import { MessagesProvider } from "./i18n/useMessages";
import { PlanBar } from "./components/PlanBar";
import { Settings } from "./components/Settings";
import { RunButton } from "./components/RunButton";
import { Splitter } from "./components/Splitter";
import { dialogOpen } from "./dialogOpen";
import { cycleArea, focusArea, registerArea } from "./focusAreas";
import { useElementSize } from "./useElementSize";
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
    const { details, explorer, plan, run, log, library, agent, layout } = useMemo(() => {
        // Only the start language counts here: a later change moves the names over (see the effect below), the plan stays.
        const details = createTableDetails(client, CATALOGS[initialLocale].languageCode);
        const plan = createPlanStore(details, files, CATALOGS[initialLocale].defaults);
        const run = createRunStore(writer, plan, undefined, client);
        // The log follows the run store from here on, so it is created before the agent session that waits for it.
        const log = createRunLogStore({ preferences, client, run });
        const library = createLibraryStore({ preferences, plan, files, defaults: CATALOGS[initialLocale].defaults });
        return {
            library,
            details,
            explorer: createExplorerStore(client, details),
            layout: createLayoutStore(preferences),
            plan,
            run,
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
    const overlay = useStore(layout, (s) => s.overlay);
    const workspace = useRef<HTMLDivElement>(null);
    const workspaceSize = useElementSize(workspace);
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

    /** Where the focus was when an overlay opened, so Escape can give it back. */
    const opener = useRef<HTMLElement | null>(null);
    const showOverlay = useCallback(
        (area: OverlayArea, moveFocus: boolean) => {
            if (layout.getState().overlay === area) return;
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            // Drawn at once, so the focus has something to land on.
            flushSync(() => layout.getState().openOverlay(area));
            if (moveFocus) focusArea(area);
        },
        [layout],
    );
    /** Closes the overlay; focus that is inside it goes back to where it came from (else to the rail's button). */
    const hideOverlay = useCallback(() => {
        const area = layout.getState().overlay;
        if (!area) return;
        const root = document.querySelector<HTMLElement>(`[data-overlay="${area}"]`);
        if (root?.contains(document.activeElement)) {
            const back = opener.current?.isConnected && !root.contains(opener.current) ? opener.current : null;
            (back ?? document.querySelector<HTMLElement>(`[data-rail="${area}"] button`))?.focus();
        }
        layout.getState().closeOverlay();
    }, [layout]);
    const toggleOverlay = useCallback(
        (area: OverlayArea) => (layout.getState().overlay === area ? hideOverlay() : showOverlay(area, true)),
        [layout, hideOverlay, showOverlay],
    );

    // Back in a window with room, a drawer that was open is simply the docked area again: nothing is left open over the canvas.
    useEffect(() => {
        const open = layout.getState().overlay;
        if ((open === "explorer" && !flyout) || (open === "inspector" && !drawer)) layout.getState().closeOverlay();
    }, [layout, flyout, drawer, overlay]);

    // Escape closes what is open over the canvas. On a card it must be heard before React Flow, which would deselect the card
    // and drop the focus: the first Escape only closes the drawer, a second one then deselects as usual.
    useEffect(() => {
        if (overlay === null) return;
        const closes = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && !dialogOpen();
        const onCard = (event: KeyboardEvent) => {
            if (!closes(event) || !(event.target instanceof Element) || !event.target.closest(".react-flow__node")) return;
            event.stopPropagation();
            hideOverlay();
        };
        const elsewhere = (event: KeyboardEvent) => {
            if (closes(event)) hideOverlay();
        };
        document.addEventListener("keydown", onCard, true);
        document.addEventListener("keydown", elsewhere);
        return () => {
            document.removeEventListener("keydown", onCard, true);
            document.removeEventListener("keydown", elsewhere);
        };
    }, [overlay, hideOverlay]);

    // An overlay must not hide what has the keyboard focus (WCAG 2.2 focus not obscured): when Tab or Shift+Tab moves the focus out
    // of it and out of its rail, it closes. A click is left alone (the user sees what they click, and the card that is clicked
    // with the drawer open opens it for that card), and so are menus and lists drawn outside the overlay and dialogs.
    useEffect(() => {
        if (overlay === null) return;
        let byKeyboard = false;
        // A key pressed inside a dialog belongs to the dialog: when it closes (Escape) the browser puts the focus back on what opened
        // it, which is no keyboard move out of the overlay. A fresh pointerdown resets the flag too. After any other keyboard command a
        // focus move outside the overlay closes it, also a programmatic one (accepted).
        const keyed = () => {
            if (!dialogOpen()) byKeyboard = true;
        };
        const pointed = () => (byKeyboard = false);
        const moved = (event: FocusEvent) => {
            if (!byKeyboard || !(event.target instanceof Element) || dialogOpen()) return;
            if (event.target.closest(`[data-overlay="${overlay}"], [data-rail="${overlay}"], [role="menu"], [role="listbox"]`)) return;
            hideOverlay();
        };
        document.addEventListener("keydown", keyed, true);
        document.addEventListener("pointerdown", pointed, true);
        document.addEventListener("focusin", moved);
        return () => {
            document.removeEventListener("keydown", keyed, true);
            document.removeEventListener("pointerdown", pointed, true);
            document.removeEventListener("focusin", moved);
        };
    }, [overlay, hideOverlay]);

    // F6, Enter on a card and the like reach a rail's area by opening it, and leave it by closing it again.
    useEffect(() => {
        const hooksFor = (area: OverlayArea, overlaid: boolean) =>
            registerArea(area, {
                open: () => overlaid && showOverlay(area, false),
                close: () => layout.getState().overlay === area && layout.getState().closeOverlay(),
            });
        const off = [hooksFor("explorer", flyout), hooksFor("inspector", drawer)];
        return () => off.forEach((remove) => remove());
    }, [layout, flyout, drawer, showOverlay]);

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
            const state = layout.getState();
            if (key === "b") {
                if (flyout) toggleOverlay("explorer");
                else state.setExplorerOpen(!state.explorerOpen);
            } else if (key === "alt-b") {
                if (drawer) toggleOverlay("inspector");
                else state.setInspectorOpen(!state.inspectorOpen);
            } else state.setDockOpen(!state.dockOpen);
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [layout, flyout, drawer, toggleOverlay]);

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
                    ref={workspace}
                    className="workspace"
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
                        <PlanBar store={plan} library={library} />
                    </div>
                    <Canvas
                        store={plan}
                        displayName={displayName}
                        // A click on a card opens the drawer, unless the user collapsed the inspector on purpose.
                        onCardOpen={() => drawer && inspectorOpen && showOverlay("inspector", false)}
                        onEmptyClick={() => layout.getState().closeOverlay()}
                        coveredRight={drawer && overlay === "inspector" ? inspectorPx : 0}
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
                    <Dock
                        store={explorer}
                        plan={plan}
                        run={run}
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
