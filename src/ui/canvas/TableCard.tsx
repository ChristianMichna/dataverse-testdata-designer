import { useEffect, useRef } from "react";
import { Handle, Position, useConnection, type ConnectionState, type InternalNode, type Node, type NodeProps } from "@xyflow/react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { editableKind, lookupRows, MAX_COUNT, MIN_COUNT, statusChoices } from "../../core/plan";
import { DraftInput } from "../components/DraftInput";
import { FieldValue } from "../components/FieldValue";
import { Icon } from "../components/Icon";
import { Select } from "../components/Select";
import { useMessages } from "../i18n/useMessages";

interface TableCardData extends Record<string, unknown> {
    store: PlanStore;
    label: string;
    /** The table's display name, shown as placeholder while the card has no alias. */
    tableName: string;
    logicalName: string;
    /** Card labels by node id, for the lookup targets. */
    labels: Record<string, string>;
    /** The display name of a table, for hints that name the tables a lookup can point to. */
    displayName: (table: string) => string;
}

const NONE: readonly string[] = [];

/** What is being dragged from a port while a connection is in progress; a string so the card only renders when it changes. */
const draggedFrom = (c: ConnectionState<InternalNode>) => (c.inProgress ? `${c.fromHandle.type}|${c.fromNode.id}|${c.fromHandle.id ?? ""}` : "");

export type TableCardNode = Node<TableCardData, "table">;

/** One table on the canvas: name, record count, bound lookups and a way to bind more. */
export function TableCard({ id, data, selected }: NodeProps<TableCardNode>) {
    const m = useMessages().card;
    const { store, label, tableName, logicalName, labels, displayName } = data;
    const scenario = useStore(store, (s) => s.scenario);
    const table = useStore(store, (s) => s.tables[logicalName]);
    const lookups = table?.lookups;
    const failed = useStore(store, (s) => s.failedTables.includes(logicalName));
    const shown = useStore(store, (s) => s.shownLookups[id]) ?? NONE;
    const dragged = useConnection(draggedFrom);
    // Where the focus goes after the next render: a row that was just added, or an add list after a removal.
    const article = useRef<HTMLElement>(null);
    const focusNext = useRef<string | null>(null);
    useEffect(() => {
        const selector = focusNext.current;
        focusNext.current = null;
        if (selector) article.current?.querySelector<HTMLElement>(selector)?.focus();
    });
    const node = scenario.nodes.find((n) => n.id === id);
    if (!node) return null;
    const [dragType = "", dragNode = "", dragHandle = ""] = dragged.split("|");
    const dragFrom = dragged ? { type: dragType, nodeId: dragNode, handle: dragHandle } : null;

    const rows = lookupRows(scenario, id, lookups, shown);
    const addableLookups = (lookups ?? []).filter((l) => !rows.some((r) => r.column === l.column));
    // Columns on the card, in the order they were added; a column the environment does not know stays removable.
    const fieldRows = table ? Object.keys(node.fields).map((name) => ({ name, column: table.columns.find((c) => c.logicalName === name) ?? null })) : [];
    const addableFields = (table?.columns ?? [])
        .filter((c) => editableKind(c) && !(c.logicalName in node.fields))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    const statuses = table ? statusChoices(table.columns) : [];
    const perParent = scenario.edges.find((e) => e.from === id && e.mode === "perParent");
    const state = store.getState();
    // Dragging from a lookup row: the cards that row may point to are marked.
    const cardDrop =
        dragFrom?.type === "source" && dragFrom.handle !== "out" && dragFrom.nodeId !== id
            ? state.canConnect(dragFrom.nodeId, dragFrom.handle, id)
                ? " drop-ok"
                : " drop-no"
            : "";

    return (
        <article ref={article} className={`card${selected ? " selected" : ""}${cardDrop}`} role="group" aria-label={m.label(label)}>
            <Handle type="target" position={Position.Right} id="in" className="port port-in" title={m.dragPortTitle} />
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
            {/* How the card behaves, not columns of the record: how many records, what the card is called, the status they end in. */}
            <div className="card-controls">
                <label className="card-count-badge" title={perParent ? m.countPerTitle(labels[perParent.to] ?? "") : m.countTitle}>
                    <span aria-hidden="true">×</span>
                    <DraftInput
                        type="number"
                        className="nodrag card-count"
                        aria-label={m.count}
                        min={MIN_COUNT}
                        max={MAX_COUNT}
                        value={String(node.count)}
                        onCommit={(count) => state.setCount(id, Number(count))}
                    />
                    <span>{perParent ? m.countPer(labels[perParent.to] ?? "") : m.countTotal}</span>
                </label>
                <label className="card-control" title={m.nameTitle}>
                    <span>{m.nameRow}</span>
                    <DraftInput
                        className="nodrag card-input"
                        aria-label={m.nameLabel}
                        placeholder={tableName}
                        value={node.alias ?? ""}
                        onCommit={(alias) => state.setAlias(id, alias)}
                    />
                </label>
                {statuses.length > 0 && (
                    <div className="card-control" title={m.statusTitle}>
                        <span>{m.status}</span>
                        <Select
                            className="nodrag card-input"
                            label={m.status}
                            value={node.status ? `${node.status.state}|${node.status.reason}` : ""}
                            options={[
                                { value: "", label: m.statusDefault },
                                ...statuses.map((c) => ({ value: `${c.state}|${c.reason}`, label: `${c.stateLabel}: ${c.reasonLabel}` })),
                            ]}
                            onChange={(next) => {
                                const [stateCode = "", reasonCode = ""] = next.split("|");
                                state.setStatus(id, next ? { state: Number(stateCode), reason: Number(reasonCode) } : null);
                            }}
                        />
                    </div>
                )}
            </div>
            <p className="card-section">{m.columnsHeading}</p>
            {failed && <p className="card-note">{m.lookupsFailed}</p>}
            {rows.length > 0 && (
                <ul className="card-lookups" aria-label={m.lookupsLabel}>
                    {rows.map((row) => {
                        const name = row.lookup?.displayName ?? row.column;
                        const unknown = lookups !== undefined && row.lookup === null;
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
                                />
                                {edge ? (
                                    <span className="lookup-text">
                                        {name} → {labels[edge.to]}
                                    </span>
                                ) : (
                                    <>
                                        <span className="lookup-name" title={name}>
                                            {name}
                                        </span>
                                        {row.candidates.length > 0 ? (
                                            <Select
                                                className="nodrag card-input lookup-target"
                                                label={m.pickTarget(name)}
                                                value=""
                                                options={[
                                                    { value: "", label: m.pickTargetPlaceholder },
                                                    ...row.candidates.map((target) => ({ value: target.id, label: labels[target.id] ?? target.table })),
                                                ]}
                                                onChange={(to) => state.connect(id, row.column, to)}
                                            />
                                        ) : (
                                            <span className="lookup-hint">
                                                {m.needCard(row.lookup?.targets.map((t) => displayName(t.table)).join(", ") ?? "")}
                                            </span>
                                        )}
                                    </>
                                )}
                                {unknown && (
                                    <span className="lookup-unknown" title={m.unknownLookupTitle}>
                                        {m.unknownLookup}
                                    </span>
                                )}
                                {edge?.mode === "perParent" && <span className="lookup-mode">{m.perParent}</span>}
                                {/* A required lookup that is empty stays: it is unbound, never closed. */}
                                {(edge || !row.required) && (
                                    <button
                                        type="button"
                                        className="nodrag icon-btn"
                                        aria-label={m.unlink(name)}
                                        title={m.unlinkTitle}
                                        onClick={() => {
                                            focusNext.current = edge && row.required ? `[data-lookup="${row.column}"] button` : "button.card-add-lookup";
                                            state.hideLookup(id, row.column);
                                        }}
                                    >
                                        <Icon name="close" size={12} />
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {addableLookups.length > 0 && (
                <Select
                    className="nodrag card-add card-add-lookup"
                    label={m.addLookup}
                    value=""
                    options={[{ value: "", label: m.addLookupPlaceholder }, ...addableLookups.map((l) => ({ value: l.column, label: l.displayName }))]}
                    onChange={(column) => {
                        focusNext.current = `[data-lookup="${column}"] button`;
                        state.showLookup(id, column);
                    }}
                />
            )}
            {fieldRows.length > 0 && (
                <ul className="card-fields" aria-label={m.fieldsLabel}>
                    {fieldRows.map(({ name, column }) => (
                        <li key={name} data-field={name} className="card-field">
                            <span className="field-name" title={name}>
                                {column?.displayName ?? name}
                            </span>
                            {column ? (
                                <FieldValue
                                    column={column}
                                    setting={node.fields[name]}
                                    className="nodrag card-field-input"
                                    // Emptying the value of a field on the card keeps the field and lets the generator fill it.
                                    onChange={(setting) => state.setField(id, name, setting ?? { kind: "generated" })}
                                />
                            ) : (
                                <span className="lookup-unknown" title={m.unknownLookupTitle}>
                                    {m.unknownLookup}
                                </span>
                            )}
                            <button
                                type="button"
                                className="nodrag icon-btn"
                                aria-label={m.removeField(column?.displayName ?? name)}
                                title={m.removeFieldTitle}
                                onClick={() => {
                                    focusNext.current = "button.card-add-field";
                                    state.setField(id, name, null);
                                }}
                            >
                                <Icon name="close" size={12} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {addableFields.length > 0 && (
                <Select
                    className="nodrag card-add card-add-field"
                    label={m.addField}
                    value=""
                    options={[
                        { value: "", label: m.addFieldPlaceholder },
                        ...addableFields.map((c) => ({ value: c.logicalName, label: `${c.displayName} (${c.logicalName})` })),
                    ]}
                    onChange={(column) => {
                        focusNext.current = `[data-field="${column}"] input, [data-field="${column}"] button`;
                        state.setField(id, column, { kind: "generated" });
                    }}
                />
            )}
        </article>
    );
}
