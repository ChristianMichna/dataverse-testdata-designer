import { useStore } from "zustand";
import { visibleColumns, type ExplorerStore } from "../../app/explorerStore";
import type { PlanStore } from "../../app/planStore";
import { cardLabels } from "../cardLabels";
import { detailsLabel, requiredLabel, typeLabel } from "../fieldFormat";
import { FieldValue } from "./FieldValue";

const COLUMN_FILTERS = [
    { id: "all", label: "Alle" },
    { id: "required", label: "Pflicht" },
    { id: "lookups", label: "Lookups" },
] as const;

interface DockProps {
    store: ExplorerStore;
    plan: PlanStore;
}

/**
 * The bottom dock. The fields tab shows the columns of the explorer's table; when that is the
 * table of the selected card, it also edits the card's values. Further tabs (Probleme,
 * Datenvorschau, Lauf, Aufräumen) join with their increments.
 */
export function Dock({ store, plan }: DockProps) {
    const state = useStore(store);
    const { detail } = state;
    const tableName = (logicalName: string) => state.catalog.find((t) => t.logicalName === logicalName)?.displayName ?? logicalName;
    const scenario = useStore(plan, (s) => s.scenario);
    const selected = useStore(plan, (s) => s.selected);
    const card = scenario.nodes.find((n) => n.id === selected && n.table === detail.table);
    const contextName = card ? cardLabels(scenario, tableName)[card.id] : detail.table && tableName(detail.table);
    const columns = detail.status === "ready" ? visibleColumns(detail.data, state) : [];
    const columnCount = detail.status === "ready" ? detail.data.columns.filter((c) => !c.attributeOf).length : 0;

    return (
        <section className="dock" aria-label="Dock">
            <div className="dock-bar">
                <div role="tablist" aria-label="Dock-Reiter">
                    <button type="button" role="tab" id="dock-tab-fields" aria-controls="dock-panel-fields" aria-selected="true" className="dock-tab">
                        Felder{detail.status === "ready" && <span className="count">{columnCount}</span>}
                    </button>
                </div>
                {contextName && <span className="dock-context">{contextName}</span>}
            </div>
            <div className="dock-body" role="tabpanel" id="dock-panel-fields" aria-labelledby="dock-tab-fields">
                {detail.status === "idle" && <p className="dock-note">Wähle links eine Tabelle, um ihre Felder zu sehen.</p>}
                {detail.status === "loading" && <p className="dock-note">Felder werden geladen …</p>}
                {detail.status === "error" && (
                    <div className="dock-note" role="alert">
                        <p>Die Felder konnten nicht geladen werden.</p>
                        <p className="note-detail">{detail.error}</p>
                        <button type="button" className="btn" onClick={() => void state.select(detail.table)}>
                            Erneut laden
                        </button>
                    </div>
                )}
                {detail.status === "ready" && (
                    <>
                        <div className="dock-filters">
                            <label className="search">
                                <input
                                    type="search"
                                    aria-label="Spalte suchen"
                                    placeholder="Spalte suchen"
                                    value={state.columnQuery}
                                    onChange={(e) => state.setColumnQuery(e.target.value)}
                                />
                            </label>
                            {COLUMN_FILTERS.map((f) => (
                                <button
                                    key={f.id}
                                    type="button"
                                    className="chip"
                                    aria-pressed={state.columnFilter === f.id}
                                    onClick={() => state.setColumnFilter(f.id)}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>
                        <div className="fields-scroll">
                            <table className="fields" aria-label={`Felder von ${tableName(detail.table)}`}>
                                <thead>
                                    <tr>
                                        <th scope="col">Spalte</th>
                                        <th scope="col">Anzeigename</th>
                                        <th scope="col">Typ</th>
                                        <th scope="col">Pflicht</th>
                                        <th scope="col">Regeln</th>
                                        {card && <th scope="col">Wert</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {columns.map((c) => (
                                        <tr key={c.logicalName}>
                                            <td className="mono">{c.logicalName}</td>
                                            <td>{c.displayName}</td>
                                            <td>{typeLabel(c, tableName)}</td>
                                            <td className="required">{requiredLabel(c)}</td>
                                            <td className="rules">{detailsLabel(c, detail.data)}</td>
                                            {card && (
                                                <td className="value">
                                                    <FieldValue
                                                        column={c}
                                                        setting={card.fields[c.logicalName]}
                                                        onChange={(setting) => plan.getState().setField(card.id, c.logicalName, setting)}
                                                    />
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {columns.length === 0 && <p className="dock-note">Keine Spalte passt zu diesem Filter.</p>}
                        </div>
                    </>
                )}
            </div>
        </section>
    );
}
