import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useStore } from "zustand";
import type { CleanupStore } from "../../app/cleanupStore";
import type { ExplorerStore } from "../../app/explorerStore";
import type { LibraryStore } from "../../app/libraryStore";
import type { PlanStore } from "../../app/planStore";
import type { RunLogStore } from "../../app/runLogStore";
import type { RunStore } from "../../app/runStore";
import { fitTabs } from "../../app/responsive";
import { planWarnings, type Issue } from "../../core/plan";
import type { Clipboard, EnvironmentInfo } from "../../core/ports";
import { cardLabels } from "../cardLabels";
import { rovingTarget } from "../roving";
import { useMessages } from "../i18n/useMessages";
import { useCollapseFocus } from "../useCollapseFocus";
import { useElementSize } from "../useElementSize";
import { Icon } from "./Icon";
import { MenuButton } from "./MenuButton";
import { ColumnsPanel } from "./ColumnsPanel";
import { LibraryPanel } from "./LibraryPanel";
import { PreviewPanel } from "./PreviewPanel";
import { CleanupPanel } from "./CleanupPanel";
import { ProblemsPanel } from "./ProblemsPanel";
import { RunLogPanel } from "./RunLogPanel";
import { RunPanel } from "./RunPanel";

export type DockTab = "columns" | "problems" | "preview" | "run" | "runlog" | "cleanup" | "library";

interface DockProps {
    store: ExplorerStore;
    plan: PlanStore;
    run: RunStore;
    cleanup: CleanupStore;
    environment: EnvironmentInfo | null;
    log: RunLogStore;
    library: LibraryStore;
    clipboard: Clipboard;
    issues: Issue[];
    tab: DockTab;
    onTab: (tab: DockTab) => void;
    /** False collapses the dock to its tab bar; a click on a tab opens it again (the parent does that in onTab). */
    open: boolean;
    onToggle: () => void;
}

/**
 * The bottom dock with its tabs. Counts are plain text, the name of the card or table sits on the right.
 * Tabs that do not fit the row move into a "more" menu; the selected tab always stays in the row.
 */
export function Dock({ store, plan, run, cleanup, environment, log, library, clipboard, issues, tab, onTab, open, onToggle }: DockProps) {
    const messages = useMessages();
    const m = messages.dock;
    const layout = messages.layout;
    const detail = useStore(store, (s) => s.detail);
    const catalog = useStore(store, (s) => s.catalog);
    const scenario = useStore(plan, (s) => s.scenario);
    const lastRunId = useStore(run, (s) => s.runId);
    // Once records of the run were deleted from here, it cannot be continued: the ids it would build on are gone.
    const runDeleted = useStore(cleanup, (s) => s.deleting.status !== "idle" && s.deleting.runId === lastRunId);
    const selected = useStore(plan, (s) => s.selected);
    const tables = useStore(plan, (s) => s.tables);
    const tableName = (logicalName: string) => catalog.find((t) => t.logicalName === logicalName)?.displayName ?? logicalName;
    const warnings = useMemo(() => planWarnings(scenario), [scenario]);
    const loggedRuns = useStore(log, (s) => s.entries.length);
    const savedCollections = useStore(library, (s) => s.entries.length);
    const labels = cardLabels(scenario, tableName);
    const card = scenario.nodes.find((n) => n.id === selected && n.table === detail.table);
    const contextName = card ? labels[card.id] : detail.table && tableName(detail.table);
    const columnName = (nodeId: string, column: string) => {
        const table = scenario.nodes.find((n) => n.id === nodeId)?.table ?? "";
        return tables[table]?.columns.find((c) => c.logicalName === column)?.displayName ?? column;
    };
    const columnCount = detail.status === "ready" ? detail.data.columns.filter((c) => !c.attributeOf).length : null;

    const toggle = useRef<HTMLButtonElement>(null);
    useCollapseFocus("dock", open, toggle);

    const tabs: Array<{ id: DockTab; label: string; count: number | null }> = [
        { id: "columns", label: m.tabs.columns, count: columnCount },
        { id: "problems", label: m.tabs.problems, count: issues.length + warnings.length },
        { id: "preview", label: m.tabs.preview, count: null },
        { id: "run", label: m.tabs.run, count: null },
        { id: "runlog", label: m.tabs.runLog, count: loggedRuns },
        { id: "cleanup", label: m.tabs.cleanup, count: null },
        { id: "library", label: m.tabs.library, count: savedCollections },
    ];

    // ARIA tabs with automatic activation: the arrows move to a tab and select it, and only the selected tab is a tab stop.
    // The arrows walk through all tabs, also the ones in the "more" menu: the tab that gets selected is shown in the row.
    const tabList = useRef<HTMLDivElement>(null);
    // Where the focus goes once the tab that was just chosen is drawn (it may have been in the menu until now).
    const [focusRequest, setFocusRequest] = useState<{ tab: DockTab } | null>(null);
    const select = (id: DockTab) => {
        setFocusRequest({ tab: id });
        onTab(id);
    };
    useEffect(() => {
        if (focusRequest) tabList.current?.querySelector<HTMLElement>(`#dock-tab-${focusRequest.tab}`)?.focus();
    }, [focusRequest]);
    const onTabKeyDown = (event: KeyboardEvent) => {
        const index = tabs.findIndex((t) => t.id === tab);
        const to = rovingTarget(event.key, index, tabs.length, "horizontal", true);
        const next = to === null ? undefined : tabs[to];
        if (!next) return;
        event.preventDefault();
        select(next.id);
    };

    // Which tabs fit: the natural width of every tab is measured on an invisible copy of the row (it exists only while the
    // row has a size; a tab bar without layout shows them all), then the pure rule decides.
    const tabsBox = useRef<HTMLDivElement>(null);
    const sizer = useRef<HTMLDivElement>(null);
    const room = useElementSize(tabsBox)?.width ?? null;
    const [natural, setNatural] = useState<{ widths: number[]; more: number } | null>(null);
    const measure = useCallback(() => {
        const copy = sizer.current;
        if (!copy) return;
        const widths = [...copy.querySelectorAll<HTMLElement>("[data-sizer-tab]")].map((el) => el.getBoundingClientRect().width);
        const more = copy.querySelector<HTMLElement>("[data-sizer-more]")?.getBoundingClientRect().width ?? 0;
        setNatural((old) =>
            old && old.more === more && old.widths.length === widths.length && old.widths.every((w, i) => w === widths[i]) ? old : { widths, more },
        );
    }, []);
    // After every render (a label or count changed) and whenever the copy changes size (a font arrived late).
    useLayoutEffect(measure);
    const measuring = room !== null;
    useLayoutEffect(() => {
        const copy = sizer.current;
        if (!copy || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        observer.observe(copy);
        return () => observer.disconnect();
    }, [measuring, measure]);
    const selectedIndex = tabs.findIndex((t) => t.id === tab);
    const shown =
        room !== null && natural && natural.widths.length === tabs.length ? fitTabs(natural.widths, room, natural.more, selectedIndex) : tabs.map((_, i) => i);
    const hiddenTabs = tabs.filter((_, i) => !shown.includes(i));
    const hiddenProblems = hiddenTabs.find((t) => t.id === "problems")?.count ?? 0;

    return (
        <section className="dock" aria-label={m.label} data-area="dock">
            <div className="dock-bar">
                <div
                    ref={tabsBox}
                    className="dock-tabs"
                    // What all tabs need (a pixel more, against rounding): the row asks for this much, so the context name gives way before a tab moves into the menu.
                    style={
                        natural ? ({ "--dock-tabs-natural": `${Math.ceil(natural.widths.reduce((sum, w) => sum + w, 0)) + 1}px` } as CSSProperties) : undefined
                    }
                >
                    <div ref={tabList} role="tablist" aria-label={m.tabsLabel} onKeyDown={onTabKeyDown}>
                        {tabs.map((t, i) =>
                            shown.includes(i) ? (
                                <button
                                    key={t.id}
                                    type="button"
                                    role="tab"
                                    id={`dock-tab-${t.id}`}
                                    aria-controls={open && tab === t.id ? `dock-panel-${t.id}` : undefined}
                                    aria-selected={tab === t.id}
                                    tabIndex={tab === t.id ? 0 : -1}
                                    className="dock-tab"
                                    onClick={() => onTab(t.id)}
                                >
                                    <TabLabel tab={t} />
                                </button>
                            ) : null,
                        )}
                    </div>
                    {hiddenTabs.length > 0 && (
                        <MenuButton
                            label={m.moreTabs(hiddenTabs.length, hiddenProblems)}
                            className={hiddenProblems > 0 ? "dock-tab dock-more alert" : "dock-tab dock-more"}
                            align="start"
                            items={hiddenTabs.map((t) => ({
                                id: t.id,
                                label: t.label,
                                detail: t.count === null ? undefined : String(t.count),
                                onSelect: () => select(t.id),
                            }))}
                        >
                            <Icon name="more" size={16} />
                            <span className="count">{hiddenTabs.length}</span>
                        </MenuButton>
                    )}
                    {room !== null && (
                        <div ref={sizer} className="dock-sizer" aria-hidden="true" inert>
                            {tabs.map((t) => (
                                <span key={t.id} className="dock-tab" data-sizer-tab>
                                    <TabLabel tab={t} />
                                </span>
                            ))}
                            <span className="dock-tab dock-more" data-sizer-more>
                                <Icon name="more" size={16} />
                                <span className="count">{tabs.length}</span>
                            </span>
                        </div>
                    )}
                </div>
                {contextName && <span className="dock-context">{contextName}</span>}
                <button
                    ref={toggle}
                    type="button"
                    className="icon-btn dock-toggle"
                    aria-label={open ? layout.hideDock : layout.showDock}
                    title={open ? layout.hideDock : layout.showDock}
                    onClick={onToggle}
                >
                    <Icon name="panelBottom" size={16} />
                </button>
            </div>
            {open && (
                <div className="dock-body" role="tabpanel" id={`dock-panel-${tab}`} aria-labelledby={`dock-tab-${tab}`}>
                    {tab === "columns" && <ColumnsPanel store={store} plan={plan} card={card} tableName={tableName} />}
                    {tab === "problems" && (
                        <ProblemsPanel
                            issues={issues}
                            warnings={warnings}
                            labels={labels}
                            columnName={columnName}
                            onSelect={(nodeId) => plan.getState().select(nodeId)}
                        />
                    )}
                    {tab === "preview" && <PreviewPanel plan={plan} labels={labels} />}
                    {tab === "run" && (
                        <RunPanel
                            run={run}
                            labels={labels}
                            onOpenCleanup={() => onTab("cleanup")}
                            onSelect={(nodeId) => plan.getState().select(nodeId)}
                            environment={environment}
                            deleted={runDeleted}
                        />
                    )}
                    {tab === "runlog" && <RunLogPanel log={log} clipboard={clipboard} tableName={tableName} />}
                    {tab === "library" && <LibraryPanel library={library} plan={plan} />}
                    {tab === "cleanup" && (
                        <CleanupPanel plan={plan} run={run} cleanup={cleanup} environment={environment} clipboard={clipboard} tableName={tableName} />
                    )}
                </div>
            )}
        </section>
    );
}

/** A tab's name and, when it has one, its count (the Problems count in the accent when there are any). */
function TabLabel({ tab }: { tab: { id: DockTab; label: string; count: number | null } }) {
    return (
        <>
            {tab.label}
            {tab.count !== null && <span className={tab.id === "problems" && tab.count > 0 ? "count alert" : "count"}>{tab.count}</span>}
        </>
    );
}
