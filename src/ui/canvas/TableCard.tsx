import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { lookupChoices, MAX_COUNT, MIN_COUNT } from "../../core/plan";
import { Icon } from "../components/Icon";

interface TableCardData extends Record<string, unknown> {
    store: PlanStore;
    label: string;
    logicalName: string;
    /** Card labels by node id, for the lookup targets. */
    labels: Record<string, string>;
}

export type TableCardNode = Node<TableCardData, "table">;

/** Commits on blur or Enter so typing "12" does not create a plan with 1 record in between. */
function CountInput({ value, onCommit }: { value: number; onCommit: (count: number) => void }) {
    const [draft, setDraft] = useState(String(value));
    const [shown, setShown] = useState(value);
    if (shown !== value) {
        setShown(value);
        setDraft(String(value));
    }
    return (
        <input
            type="number"
            className="nodrag card-count"
            aria-label="Anzahl"
            min={MIN_COUNT}
            max={MAX_COUNT}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
                onCommit(Number(draft));
                // A refused or clamped value must not stay visible; a changed value arrives as a new `value`.
                setDraft(String(value));
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
            }}
        />
    );
}

/** One table on the canvas: name, record count, bound lookups and a way to bind more. */
export function TableCard({ id, data, selected }: NodeProps<TableCardNode>) {
    const { store, label, logicalName, labels } = data;
    const scenario = useStore(store, (s) => s.scenario);
    const lookups = useStore(store, (s) => s.lookups[logicalName]);
    const failed = useStore(store, (s) => s.failedTables.includes(logicalName));
    const node = scenario.nodes.find((n) => n.id === id);
    if (!node) return null;

    const choices = lookups ? lookupChoices(scenario, id, lookups) : [];
    // Bound edges come from the plan, not the metadata, so edges of unknown columns stay visible and removable.
    const bound = scenario.edges.filter((e) => e.from === id).map((edge) => ({ edge, lookup: lookups?.find((l) => l.column === edge.column) ?? null }));
    const options = choices.filter((c) => c.current === null).flatMap((c) => c.candidates.map((target) => ({ choice: c, target })));
    const perParent = scenario.edges.find((e) => e.from === id && e.mode === "perParent");
    const state = store.getState();

    return (
        <article className={`card${selected ? " selected" : ""}`} role="group" aria-label={`Karte ${label}`}>
            <Handle type="target" position={Position.Right} id="in" className="port port-in" />
            <Handle type="source" position={Position.Left} id="out" className="port port-out" />
            <header className="card-head">
                <div className="card-title">
                    <p className="card-name">{label}</p>
                    <p className="card-logical">{logicalName}</p>
                </div>
                <button type="button" className="nodrag icon-btn" aria-label="Karte entfernen" title="Karte entfernen" onClick={() => state.remove(id)}>
                    <Icon name="close" size={14} />
                </button>
            </header>
            <label className="card-row">
                <span>{perParent ? `Anzahl je ${labels[perParent.to] ?? ""}` : "Anzahl"}</span>
                <CountInput value={node.count} onCommit={(count) => state.setCount(id, count)} />
            </label>
            {failed && <p className="card-note">Verweise konnten nicht geladen werden.</p>}
            {bound.length > 0 && (
                <ul className="card-lookups" aria-label="Verweise">
                    {bound.map(({ edge, lookup }) => {
                        const name = lookup?.displayName ?? edge.column;
                        const unknown = lookups !== undefined && lookup === null;
                        return (
                            <li key={edge.column} className="card-lookup">
                                <Handle type="source" position={Position.Left} id={edge.column} className="port port-lookup" />
                                <span className="lookup-text">
                                    {name} → {labels[edge.to]}
                                </span>
                                {unknown && (
                                    <span className="lookup-unknown" title="Diese Spalte gibt es in dieser Umgebung nicht.">
                                        unbekannt
                                    </span>
                                )}
                                {edge.mode === "perParent" && <span className="lookup-mode">je</span>}
                                <button
                                    type="button"
                                    className="nodrag icon-btn"
                                    aria-label={`Verweis ${name} lösen`}
                                    title="Verweis lösen"
                                    onClick={() => state.disconnect(id, edge.column)}
                                >
                                    <Icon name="close" size={12} />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {options.length > 0 && (
                <select
                    className="nodrag card-add"
                    aria-label="Verweis hinzufügen"
                    value=""
                    onChange={(e) => {
                        const [column = "", to = ""] = e.target.value.split("|");
                        state.connect(id, column, to);
                    }}
                >
                    <option value="">Verweis hinzufügen …</option>
                    {options.map(({ choice, target }) => (
                        <option key={`${choice.lookup.column}|${target.id}`} value={`${choice.lookup.column}|${target.id}`}>
                            {choice.lookup.displayName} → {labels[target.id]}
                        </option>
                    ))}
                </select>
            )}
        </article>
    );
}
