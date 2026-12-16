import { useState } from "react";
import { useStore } from "zustand";
import type { ExplorerStore } from "../../app/explorerStore";
import type { PlanStore } from "../../app/planStore";
import type { Issue } from "../../core/plan";
import { cardLabels } from "../cardLabels";
import { FieldsPanel } from "./FieldsPanel";
import { PreviewPanel } from "./PreviewPanel";
import { ProblemsPanel } from "./ProblemsPanel";

type DockTab = "fields" | "problems" | "preview";

interface DockProps {
    store: ExplorerStore;
    plan: PlanStore;
    issues: Issue[];
}

/**
 * The bottom dock with its tabs. Further tabs (Lauf, Aufräumen) join with their
 * increments. Counts are plain text, the name of the card or table sits on the right.
 */
export function Dock({ store, plan, issues }: DockProps) {
    const [tab, setTab] = useState<DockTab>("fields");
    const detail = useStore(store, (s) => s.detail);
    const catalog = useStore(store, (s) => s.catalog);
    const scenario = useStore(plan, (s) => s.scenario);
    const selected = useStore(plan, (s) => s.selected);
    const tables = useStore(plan, (s) => s.tables);
    const tableName = (logicalName: string) => catalog.find((t) => t.logicalName === logicalName)?.displayName ?? logicalName;
    const labels = cardLabels(scenario, tableName);
    const card = scenario.nodes.find((n) => n.id === selected && n.table === detail.table);
    const contextName = card ? labels[card.id] : detail.table && tableName(detail.table);
    const columnName = (nodeId: string, column: string) => {
        const table = scenario.nodes.find((n) => n.id === nodeId)?.table ?? "";
        return tables[table]?.columns.find((c) => c.logicalName === column)?.displayName ?? column;
    };
    const columnCount = detail.status === "ready" ? detail.data.columns.filter((c) => !c.attributeOf).length : null;

    const tabs: Array<{ id: DockTab; label: string; count: number | null }> = [
        { id: "fields", label: "Felder", count: columnCount },
        { id: "problems", label: "Probleme", count: issues.length },
        { id: "preview", label: "Datenvorschau", count: null },
    ];

    return (
        <section className="dock" aria-label="Dock">
            <div className="dock-bar">
                <div role="tablist" aria-label="Dock-Reiter">
                    {tabs.map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            role="tab"
                            id={`dock-tab-${t.id}`}
                            aria-controls={tab === t.id ? `dock-panel-${t.id}` : undefined}
                            aria-selected={tab === t.id}
                            className="dock-tab"
                            onClick={() => setTab(t.id)}
                        >
                            {t.label}
                            {t.count !== null && <span className={t.id === "problems" && t.count > 0 ? "count alert" : "count"}>{t.count}</span>}
                        </button>
                    ))}
                </div>
                {contextName && <span className="dock-context">{contextName}</span>}
            </div>
            <div className="dock-body" role="tabpanel" id={`dock-panel-${tab}`} aria-labelledby={`dock-tab-${tab}`}>
                {tab === "fields" && <FieldsPanel store={store} plan={plan} card={card} tableName={tableName} />}
                {tab === "problems" && (
                    <ProblemsPanel issues={issues} labels={labels} columnName={columnName} onSelect={(nodeId) => plan.getState().select(nodeId)} />
                )}
                {tab === "preview" && <PreviewPanel plan={plan} labels={labels} />}
            </div>
        </section>
    );
}
