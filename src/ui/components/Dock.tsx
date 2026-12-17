import { useMemo, useRef, type KeyboardEvent } from "react";
import { useStore } from "zustand";
import type { CleanupStore } from "../../app/cleanupStore";
import type { ExplorerStore } from "../../app/explorerStore";
import type { LibraryStore } from "../../app/libraryStore";
import type { PlanStore } from "../../app/planStore";
import type { RunLogStore } from "../../app/runLogStore";
import type { RunStore } from "../../app/runStore";
import { planWarnings, type Issue } from "../../core/plan";
import type { Clipboard, EnvironmentInfo } from "../../core/ports";
import { cardLabels } from "../cardLabels";
import { rovingTarget } from "../roving";
import { useMessages } from "../i18n/useMessages";
import { useCollapseFocus } from "../useCollapseFocus";
import { Icon } from "./Icon";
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
 */
export function Dock({ store, plan, run, cleanup, environment, log, library, clipboard, issues, tab, onTab, open, onToggle }: DockProps) {
    const messages = useMessages();
    const m = messages.dock;
    const layout = messages.layout;
    const detail = useStore(store, (s) => s.detail);
    const catalog = useStore(store, (s) => s.catalog);
    const scenario = useStore(plan, (s) => s.scenario);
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
    useCollapseFocus(open, toggle);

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
    const tabList = useRef<HTMLDivElement>(null);
    const onTabKeyDown = (event: KeyboardEvent) => {
        const index = tabs.findIndex((t) => t.id === tab);
        const to = rovingTarget(event.key, index, tabs.length, "horizontal", true);
        const next = to === null ? undefined : tabs[to];
        if (!next) return;
        event.preventDefault();
        onTab(next.id);
        tabList.current?.querySelector<HTMLElement>(`#dock-tab-${next.id}`)?.focus();
    };

    return (
        <section className="dock" aria-label={m.label} data-area="dock">
            <div className="dock-bar">
                <div ref={tabList} role="tablist" aria-label={m.tabsLabel} onKeyDown={onTabKeyDown}>
                    {tabs.map((t) => (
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
                            {t.label}
                            {t.count !== null && <span className={t.id === "problems" && t.count > 0 ? "count alert" : "count"}>{t.count}</span>}
                        </button>
                    ))}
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
                    {tab === "run" && <RunPanel run={run} labels={labels} onOpenCleanup={() => onTab("cleanup")} />}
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
