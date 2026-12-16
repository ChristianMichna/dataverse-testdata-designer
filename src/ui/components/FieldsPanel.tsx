import { useDeferredValue, useMemo, type CSSProperties } from "react";
import { useStore } from "zustand";
import { visibleColumns, type ExplorerStore } from "../../app/explorerStore";
import type { PlanNode } from "../../core/plan";
import type { PlanStore } from "../../app/planStore";
import { detailsLabel, requiredLabel, typeLabel } from "../fieldFormat";
import { useMessages } from "../i18n/useMessages";
import { useWindowedRows } from "../useWindowedRows";
import { FieldValue } from "./FieldValue";

interface FieldsPanelProps {
    store: ExplorerStore;
    plan: PlanStore;
    /** The selected card when it shows the explorer's table; its values can be edited here. */
    card: PlanNode | undefined;
    tableName: (logicalName: string) => string;
}

/** Height of one row in px. Every row has it (CSS reads it from `--field-row-height`), so rows can be drawn on demand. */
const ROW_HEIGHT = 34;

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
    // The search box shows what was typed at once; the rows catch up when the browser has a moment.
    const columnQuery = useDeferredValue(state.columnQuery);
    const columns = useMemo(
        () => (detail.status === "ready" ? visibleColumns(detail.data, { columnQuery, columnFilter: state.columnFilter }) : []),
        [detail, columnQuery, state.columnFilter],
    );
    const { attach, start, end, before, after } = useWindowedRows(columns.length, ROW_HEIGHT, `${detail.table}|${columnQuery}|${state.columnFilter}`);
    const columnCount = card ? 6 : 5;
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
                    <div className="fields-scroll" ref={attach}>
                        <table
                            className="fields"
                            aria-label={m.tableLabel(tableName(detail.table))}
                            aria-rowcount={columns.length + 1}
                            style={{ "--field-row-height": `${ROW_HEIGHT}px` } as CSSProperties}
                        >
                            <colgroup>
                                <col className="col-column" />
                                <col className="col-display" />
                                <col className="col-type" />
                                <col className="col-required" />
                                <col className="col-rules" />
                                {card && <col className="col-value" />}
                            </colgroup>
                            <thead>
                                <tr aria-rowindex={1}>
                                    <th scope="col">{m.columnHeader}</th>
                                    <th scope="col">{m.displayNameHeader}</th>
                                    <th scope="col">{m.typeHeader}</th>
                                    <th scope="col">{m.requiredHeader}</th>
                                    <th scope="col">{m.rulesHeader}</th>
                                    {card && <th scope="col">{m.valueHeader}</th>}
                                </tr>
                            </thead>
                            <tbody>
                                <tr aria-hidden="true" className="fields-spacer" style={{ height: before }}>
                                    <td colSpan={columnCount} />
                                </tr>
                                {columns.slice(start, end).map((c, i) => {
                                    const rules = detailsLabel(c, detail.data, messages);
                                    return (
                                        <tr key={c.logicalName} aria-rowindex={start + i + 2}>
                                            <td className="mono" title={c.logicalName}>
                                                {c.logicalName}
                                            </td>
                                            <td title={c.displayName}>{c.displayName}</td>
                                            <td>{typeLabel(c, tableName, messages)}</td>
                                            <td className="required">{requiredLabel(c, messages)}</td>
                                            <td className="rules" title={rules}>
                                                {rules}
                                            </td>
                                            {card && (
                                                <td className="value">
                                                    <FieldValue
                                                        commitOnUnmount
                                                        column={c}
                                                        setting={card.fields[c.logicalName]}
                                                        onChange={(setting) => plan.getState().setField(card.id, c.logicalName, setting)}
                                                    />
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                                <tr aria-hidden="true" className="fields-spacer" style={{ height: after }}>
                                    <td colSpan={columnCount} />
                                </tr>
                            </tbody>
                        </table>
                        {columns.length === 0 && <p className="dock-note">{m.noMatch}</p>}
                    </div>
                </>
            )}
        </>
    );
}
