import { useStore } from "zustand";
import { visibleColumns, type ExplorerStore } from "../../app/explorerStore";
import type { PlanNode } from "../../core/plan";
import type { PlanStore } from "../../app/planStore";
import { detailsLabel, requiredLabel, typeLabel } from "../fieldFormat";
import { useMessages } from "../i18n/useMessages";
import { FieldValue } from "./FieldValue";

interface FieldsPanelProps {
    store: ExplorerStore;
    plan: PlanStore;
    /** The selected card when it shows the explorer's table; its values can be edited here. */
    card: PlanNode | undefined;
    tableName: (logicalName: string) => string;
}

/** The fields tab: the columns of the explorer's table, and the values of the selected card. */
export function FieldsPanel({ store, plan, card, tableName }: FieldsPanelProps) {
    const messages = useMessages();
    const m = messages.fields;
    const columnFilters = [
        { id: "all", label: m.filterAll },
        { id: "required", label: m.filterRequired },
        { id: "lookups", label: m.filterLookups },
    ] as const;
    const state = useStore(store);
    const { detail } = state;
    const columns = detail.status === "ready" ? visibleColumns(detail.data, state) : [];
    return (
        <>
            {detail.status === "idle" && <p className="dock-note">{m.pickTable}</p>}
            {detail.status === "loading" && <p className="dock-note">{m.loading}</p>}
            {detail.status === "error" && (
                <div className="dock-note" role="alert">
                    <p>{m.loadFailed}</p>
                    <p className="note-detail">{detail.error}</p>
                    <button type="button" className="btn" onClick={() => void state.select(detail.table)}>
                        {m.reload}
                    </button>
                </div>
            )}
            {detail.status === "ready" && (
                <>
                    <div className="dock-filters">
                        <label className="search">
                            <input
                                type="search"
                                aria-label={m.searchLabel}
                                placeholder={m.searchLabel}
                                value={state.columnQuery}
                                onChange={(e) => state.setColumnQuery(e.target.value)}
                            />
                        </label>
                        {columnFilters.map((f) => (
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
                        <table className="fields" aria-label={m.tableLabel(tableName(detail.table))}>
                            <thead>
                                <tr>
                                    <th scope="col">{m.columnHeader}</th>
                                    <th scope="col">{m.displayNameHeader}</th>
                                    <th scope="col">{m.typeHeader}</th>
                                    <th scope="col">{m.requiredHeader}</th>
                                    <th scope="col">{m.rulesHeader}</th>
                                    {card && <th scope="col">{m.valueHeader}</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {columns.map((c) => (
                                    <tr key={c.logicalName}>
                                        <td className="mono">{c.logicalName}</td>
                                        <td>{c.displayName}</td>
                                        <td>{typeLabel(c, tableName, messages)}</td>
                                        <td className="required">{requiredLabel(c, messages)}</td>
                                        <td className="rules">{detailsLabel(c, detail.data, messages)}</td>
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
                        {columns.length === 0 && <p className="dock-note">{m.noMatch}</p>}
                    </div>
                </>
            )}
        </>
    );
}
