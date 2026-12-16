import { useStore } from "zustand";
import { visibleColumns, type ExplorerStore } from "../../app/explorerStore";
import type { PlanNode } from "../../core/plan";
import type { PlanStore } from "../../app/planStore";
import { detailsLabel, requiredLabel, typeLabel } from "../fieldFormat";
import { FieldValue } from "./FieldValue";

const COLUMN_FILTERS = [
    { id: "all", label: "Alle" },
    { id: "required", label: "Pflicht" },
    { id: "lookups", label: "Lookups" },
] as const;

interface FieldsPanelProps {
    store: ExplorerStore;
    plan: PlanStore;
    /** The selected card when it shows the explorer's table; its values can be edited here. */
    card: PlanNode | undefined;
    tableName: (logicalName: string) => string;
}

/** The fields tab: the columns of the explorer's table, and the values of the selected card. */
export function FieldsPanel({ store, plan, card, tableName }: FieldsPanelProps) {
    const state = useStore(store);
    const { detail } = state;
    const columns = detail.status === "ready" ? visibleColumns(detail.data, state) : [];
    return (
        <>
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
        </>
    );
}
