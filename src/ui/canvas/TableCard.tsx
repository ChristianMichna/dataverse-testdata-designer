import { Handle, Position, useConnection, type ConnectionState, type InternalNode, type Node, type NodeProps } from "@xyflow/react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { multipliersOf } from "../../core/plan";
import { cardModel } from "../cardModel";
import { Icon } from "../components/Icon";
import { RequiredMark } from "../components/RequiredMark";
import { TableTag } from "../components/TableTag";
import { isChosen, settingText } from "../fieldFormat";
import { useMessages } from "../i18n/useMessages";

interface TableCardData extends Record<string, unknown> {
    store: PlanStore;
    label: string;
    logicalName: string;
    /** Card labels by node id, for the lookup targets. */
    labels: Record<string, string>;
}

const NONE: readonly string[] = [];

/** What is being dragged from a port while a connection is in progress; a string so the card only renders when it changes. */
const draggedFrom = (c: ConnectionState<InternalNode>) => (c.inProgress ? `${c.fromHandle.type}|${c.fromNode.id}|${c.fromHandle.id ?? ""}` : "");

export type TableCardNode = Node<TableCardData, "table">;

/**
 * One table on the canvas, as an overview: name, how many records, the status they end in, every lookup and every
 * column the user chose with its value. It is edited in the inspector; the ports of the lookup rows stay here,
 * because a link is made by dragging from a row to a card.
 */
export function TableCard({ id, data, selected }: NodeProps<TableCardNode>) {
    const messages = useMessages();
    const m = messages.card;
    const { store, label, logicalName, labels } = data;
    const scenario = useStore(store, (s) => s.scenario);
    const table = useStore(store, (s) => s.tables[logicalName]);
    const shown = useStore(store, (s) => s.shownLookups[id]) ?? NONE;
    const dragged = useConnection(draggedFrom);
    const node = scenario.nodes.find((n) => n.id === id);
    if (!node) return null;
    const [dragType = "", dragNode = "", dragHandle = ""] = dragged.split("|");
    const dragFrom = dragged ? { type: dragType, nodeId: dragNode, handle: dragHandle } : null;

    const { rows, fieldRows, statuses } = cardModel(scenario, node, table, shown);
    const existing = node.existing;
    const existingColumn = existing?.column ? table?.columns.find((c) => c.logicalName === existing.column) : undefined;
    const existingText = existingColumn && existing?.value != null ? settingText(existingColumn, { kind: "fixed", value: existing.value }, messages) : "";
    const chosen = node.status;
    const status = chosen && statuses.find((c) => c.state === chosen.state && c.reason === chosen.reason);
    // The cards this card is created for each record of; the chips of its lookup rows say the same row by row.
    const forEach = multipliersOf(scenario, id);
    const perParents = forEach.map((e) => labels[e.to] ?? "");
    const existingIds = new Set(scenario.nodes.filter((n) => n.existing).map((n) => n.id));
    const state = store.getState();
    // Dragging from a lookup row: the cards that row may point to are marked.
    const cardDrop =
        dragFrom?.type === "source" && dragFrom.handle !== "out" && dragFrom.nodeId !== id
            ? state.canConnect(dragFrom.nodeId, dragFrom.handle, id)
                ? " drop-ok"
                : " drop-no"
            : "";

    return (
        <article className={`card${selected ? " selected" : ""}${cardDrop}`} role="group" aria-label={m.label(label)}>
            <Handle type="target" position={Position.Right} id="in" className="port port-in" title={m.dragPortTitle} role="img" aria-label={m.portIn(label)} />
            {!node.existing && <Handle type="source" position={Position.Left} id="out" className="port port-out" role="img" aria-label={m.portOut(label)} />}
            <header className="card-head">
                <TableTag logicalName={logicalName} />
                <div className="card-title">
                    <p className="card-name">{label}</p>
                    <div className="card-meta">
                        <p className="card-logical">{logicalName}</p>
                        {node.existing ? (
                            <span className="card-count-badge" title={m.existingTitle}>
                                <span className="card-count-unit">{node.existing.pool ? m.existingPoolBadge(node.existing.pool.size) : m.existingBadge}</span>
                            </span>
                        ) : (
                            <span className="card-count-badge" title={perParents.length > 0 ? m.countPerTitle(perParents) : m.countTitle}>
                                <span aria-hidden="true">×</span>
                                <span className="card-count-value">{node.count}</span>
                                <span className="card-count-unit">{perParents.length > 0 ? m.countPer(perParents) : m.countTotal(node.count)}</span>
                            </span>
                        )}
                    </div>
                </div>
                <button type="button" className="nodrag icon-btn" aria-label={m.remove} title={m.remove} onClick={() => state.remove(id)}>
                    <Icon name="close" size={14} />
                </button>
            </header>
            {node.existing && (
                <ul className="card-rows" aria-label={m.existingColumn}>
                    <li className="card-field">
                        <span className="field-name">{existingColumn?.displayName ?? node.existing.column ?? m.existingColumn}</span>
                        <span className={`card-value${existingText ? "" : " muted"}`} title={existingText}>
                            {existingText || m.existingNotChosen}
                        </span>
                    </li>
                </ul>
            )}
            {(rows.length > 0 || fieldRows.length > 0) && (
                <ul className="card-rows" aria-label={m.columnsHeading}>
                    {rows.map((row) => {
                        const name = row.lookup?.displayName ?? row.column;
                        const edge = row.current;
                        const drop = dragFrom?.type === "target" ? (state.canConnect(id, row.column, dragFrom.nodeId) ? " drop-ok" : " drop-no") : "";
                        return (
                            <li key={row.column} data-lookup={row.column} className={`card-lookup${edge ? "" : " open"}${drop}`}>
                                <Handle
                                    type="source"
                                    position={Position.Left}
                                    id={row.column}
                                    className="port port-lookup"
                                    title={edge ? undefined : m.dropPortTitle}
                                    role="img"
                                    aria-label={m.portLookup(name)}
                                />
                                <span className="field-name" title={name}>
                                    <span className="name-text">{name}</span>
                                    {row.required && <RequiredMark label={m.requiredTag} />}
                                </span>
                                <span className={`card-value${edge ? "" : " muted"}`} title={edge ? `→ ${labels[edge.to] ?? ""}` : undefined}>
                                    {edge ? `→ ${labels[edge.to]}` : m.lookupOpen}
                                    {edge && !existingIds.has(edge.to) && (
                                        <span
                                            className={`lookup-mode ${forEach.some((e) => e.id === edge.id) ? "each" : "spread"}`}
                                            title={forEach.some((e) => e.id === edge.id) ? m.chipEachTitle : m.chipSpreadTitle}
                                        >
                                            {forEach.some((e) => e.id === edge.id) ? m.chipEach : m.chipSpread}
                                        </span>
                                    )}
                                </span>
                            </li>
                        );
                    })}
                    {fieldRows.map(({ name, column }) => {
                        const text = column ? settingText(column, node.fields[name], messages) : m.unknownLookup;
                        return (
                            <li key={name} data-field={name} className="card-field">
                                <span className="field-name" title={name}>
                                    {column?.displayName ?? name}
                                </span>
                                <span className={`card-value${isChosen(node.fields[name]) ? "" : " muted"}`} title={text}>
                                    {text}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
            {status && (
                <p className="card-status">
                    <span className="card-status-dot" aria-hidden="true" />
                    {m.statusOnCard(`${status.stateLabel}: ${status.reasonLabel}`)}
                </p>
            )}
        </article>
    );
}
