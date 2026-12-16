import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { lookupChoices, MAX_COUNT, MIN_COUNT, statusChoices } from "../../core/plan";
import { DraftInput } from "../components/DraftInput";
import { Icon } from "../components/Icon";
import { useMessages } from "../i18n/useMessages";

interface TableCardData extends Record<string, unknown> {
    store: PlanStore;
    label: string;
    /** The table's display name, shown as placeholder while the card has no alias. */
    tableName: string;
    logicalName: string;
    /** Card labels by node id, for the lookup targets. */
    labels: Record<string, string>;
}

export type TableCardNode = Node<TableCardData, "table">;

/** One table on the canvas: name, record count, bound lookups and a way to bind more. */
export function TableCard({ id, data, selected }: NodeProps<TableCardNode>) {
    const m = useMessages().card;
    const { store, label, tableName, logicalName, labels } = data;
    const scenario = useStore(store, (s) => s.scenario);
    const table = useStore(store, (s) => s.tables[logicalName]);
    const lookups = table?.lookups;
    const failed = useStore(store, (s) => s.failedTables.includes(logicalName));
    const node = scenario.nodes.find((n) => n.id === id);
    if (!node) return null;

    const choices = lookups ? lookupChoices(scenario, id, lookups) : [];
    // Bound edges come from the plan, not the metadata, so edges of unknown columns stay visible and removable.
    const bound = scenario.edges.filter((e) => e.from === id).map((edge) => ({ edge, lookup: lookups?.find((l) => l.column === edge.column) ?? null }));
    const options = choices.filter((c) => c.current === null).flatMap((c) => c.candidates.map((target) => ({ choice: c, target })));
    const statuses = table ? statusChoices(table.columns) : [];
    const perParent = scenario.edges.find((e) => e.from === id && e.mode === "perParent");
    const state = store.getState();

    return (
        <article className={`card${selected ? " selected" : ""}`} role="group" aria-label={m.label(label)}>
            <Handle type="target" position={Position.Right} id="in" className="port port-in" />
            <Handle type="source" position={Position.Left} id="out" className="port port-out" />
            <header className="card-head">
                <div className="card-title">
                    <p className="card-name">{label}</p>
                    <p className="card-logical">{logicalName}</p>
                </div>
                <button type="button" className="nodrag icon-btn" aria-label={m.remove} title={m.remove} onClick={() => state.remove(id)}>
                    <Icon name="close" size={14} />
                </button>
            </header>
            <label className="card-row">
                <span>{m.nameRow}</span>
                <DraftInput
                    className="nodrag card-input"
                    aria-label={m.nameLabel}
                    placeholder={tableName}
                    value={node.alias ?? ""}
                    onCommit={(alias) => state.setAlias(id, alias)}
                />
            </label>
            <label className="card-row">
                <span>{perParent ? m.countPer(labels[perParent.to] ?? "") : m.count}</span>
                <DraftInput
                    type="number"
                    className="nodrag card-count"
                    aria-label={m.count}
                    min={MIN_COUNT}
                    max={MAX_COUNT}
                    value={String(node.count)}
                    onCommit={(count) => state.setCount(id, Number(count))}
                />
            </label>
            {statuses.length > 0 && (
                <label className="card-row">
                    <span>{m.status}</span>
                    <select
                        className="nodrag card-input"
                        aria-label={m.status}
                        value={node.status ? `${node.status.state}|${node.status.reason}` : ""}
                        onChange={(e) => {
                            const [stateCode = "", reasonCode = ""] = e.target.value.split("|");
                            state.setStatus(id, e.target.value ? { state: Number(stateCode), reason: Number(reasonCode) } : null);
                        }}
                    >
                        <option value="">{m.statusDefault}</option>
                        {statuses.map((c) => (
                            <option key={c.reason} value={`${c.state}|${c.reason}`}>
                                {c.stateLabel}: {c.reasonLabel}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {failed && <p className="card-note">{m.lookupsFailed}</p>}
            {bound.length > 0 && (
                <ul className="card-lookups" aria-label={m.lookupsLabel}>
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
                                    <span className="lookup-unknown" title={m.unknownLookupTitle}>
                                        {m.unknownLookup}
                                    </span>
                                )}
                                {edge.mode === "perParent" && <span className="lookup-mode">{m.perParent}</span>}
                                <button
                                    type="button"
                                    className="nodrag icon-btn"
                                    aria-label={m.unlink(name)}
                                    title={m.unlinkTitle}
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
                    aria-label={m.addLookup}
                    value=""
                    onChange={(e) => {
                        const [column = "", to = ""] = e.target.value.split("|");
                        state.connect(id, column, to);
                    }}
                >
                    <option value="">{m.addLookupPlaceholder}</option>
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
