import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { TableDetail } from "../../core/metadata";
import { clampCount, MAX_COUNT, MAX_POOL, MIN_COUNT, multipliersOf, recordTotals, type ExistingRecord } from "../../core/plan";
import { addableOf, cardModel, findableColumns } from "../cardModel";
import { useMessages } from "../i18n/useMessages";
import { useCollapseFocus } from "../useCollapseFocus";
import { Associations } from "./Associations";
import { DraftInput } from "./DraftInput";
import { FieldValue } from "./FieldValue";
import { Icon } from "./Icon";
import { LinkInspector } from "./LinkInspector";
import { RequiredMark } from "./RequiredMark";
import { Select } from "./Select";

const NONE: readonly string[] = [];

interface InspectorProps {
    plan: PlanStore;
    /** Card labels by node id, for the lookup targets. */
    labels: Record<string, string>;
    /** The display name of a table, for hints that name the tables a lookup can point to. */
    displayName: (table: string) => string;
    /** False collapses the inspector to a narrow rail with a button to open it. */
    open: boolean;
    /** A narrow window: the rail is always there and the inspector opens as a drawer over the canvas instead of beside it. */
    drawer?: boolean;
    onToggle: () => void;
}

/**
 * Where the selected card is edited: how many records, its canvas name, the status they end in, its lookups and
 * its columns. The card on the canvas only shows the result, so the canvas stays a readable overview.
 */
export function Inspector({ plan, labels, displayName, open, drawer = false, onToggle }: InspectorProps) {
    const messages = useMessages();
    const m = messages.card;
    const t = messages.inspector;
    const layout = messages.layout;
    const scenario = useStore(plan, (s) => s.scenario);
    const selected = useStore(plan, (s) => s.selected);
    const selection = useStore(plan, (s) => s.selection);
    const link = useStore(plan, (s) => s.link);
    const node = scenario.nodes.find((n) => n.id === selected);
    const selectedName = node ? (labels[node.id] ?? node.table) : null;
    const table = useStore(plan, (s) => (node ? s.tables[node.table] : undefined));
    const failed = useStore(plan, (s) => (node ? s.failedTables.includes(node.table) : false));
    const shown = useStore(plan, (s) => (node ? s.shownLookups[node.id] : undefined)) ?? NONE;

    // The model is worked out from the plan (what every "for each" option would make of the total), so it is kept until the plan or the card changes.
    const model = useMemo(() => node && cardModel(scenario, node, table, shown), [scenario, node, table, shown]);

    const countHint = useId();
    /** The last count typed and committed on a card; the hint below is derived from it (see `clamped`). */
    const [typed, setTyped] = useState<{ node: string; text: string } | null>(null);
    // Another card starts without a hint.
    if (typed !== null && typed.node !== selected) setTyped(null);
    const root = useRef<HTMLElement>(null);
    const rail = useRef<HTMLButtonElement>(null);
    const hide = useRef<HTMLButtonElement>(null);
    const panelId = useId();
    useCollapseFocus("inspector", open, rail, hide);
    // Where the focus goes after the next render: a row that was just added, or an add list after a removal.
    const focusNext = useRef<string | null>(null);
    useEffect(() => {
        const selector = focusNext.current;
        focusNext.current = null;
        if (selector) root.current?.querySelector<HTMLElement>(selector)?.focus();
    });

    // The rail stands for the inspector while it is collapsed, and always in a narrow window (then it also names the card
    // the drawer shows). It is the inspector's landmark and focus target only while the inspector itself is out of sight.
    // One element throughout, so the focus stays on the button when the drawer opens and closes.
    const railLabel = drawer ? layout.inspectorRail : layout.showInspector;
    const railOnly = !open;
    const railEl = (
        <div
            className="inspector-rail nokey"
            role={railOnly ? "complementary" : undefined}
            aria-label={railOnly ? t.label : undefined}
            data-area={railOnly ? "inspector" : undefined}
            data-rail="inspector"
        >
            <button
                ref={rail}
                type="button"
                className="icon-btn"
                aria-label={railLabel}
                title={railLabel}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                onClick={onToggle}
            >
                <Icon name="panelRight" size={16} />
            </button>
            {drawer && (
                <span className="rail-title label" aria-hidden="true">
                    {t.label}
                    {selectedName && <b> · {selectedName}</b>}
                </span>
            )}
        </div>
    );
    if (!open) return <>{railEl}</>;

    const state = plan.getState();
    // The hint shows while the card still holds the value the tool corrected the typed one to. Once the count differs
    // (undo or another change) it disappears, because the hint would then describe a number that is no longer on the card.
    const clamped =
        node && typed?.node === node.id && clampCount(Number(typed.text)) !== Number(typed.text) && clampCount(Number(typed.text)) === node.count
            ? { entered: typed.text, used: node.count }
            : null;
    const addable = node && model && addableOf(node, table, model.rows);
    // The cards this card is created for each record of: its count is per record (or combination of records) of them.
    const multipliers = node ? multipliersOf(scenario, node.id) : [];
    const perParents = multipliers.map((e) => labels[e.to] ?? "");
    const totals = recordTotals(scenario);
    const id = node?.id ?? "";

    // "nokey": React Flow ignores keys typed in inputs and selects; without it Backspace on a button in here would delete the selected card.
    return (
        <>
            {drawer && railEl}
            <aside
                ref={root}
                id={panelId}
                className={drawer ? "inspector drawer nokey" : "inspector nokey"}
                aria-label={t.label}
                data-area="inspector"
                data-overlay={drawer ? "inspector" : undefined}
            >
                <div className="inspector-head">
                    <h2 className="label">{t.label}</h2>
                    <button ref={hide} type="button" className="icon-btn" aria-label={layout.hideInspector} title={layout.hideInspector} onClick={onToggle}>
                        <Icon name="panelRight" size={16} />
                    </button>
                </div>
                {link && !node ? (
                    <LinkInspector plan={plan} link={link} labels={labels} />
                ) : !node || !model || !addable ? (
                    <p className="inspector-note">{t.empty}</p>
                ) : (
                    <div className="inspector-body" key={node.id}>
                        {selection.length > 1 && <p className="inspector-note">{t.several(labels[node.id] ?? node.table, selection.length)}</p>}
                        <div className="inspector-title">
                            <div>
                                <p className="card-name">{labels[node.id] ?? node.table}</p>
                                <p className="card-logical">{node.table}</p>
                            </div>
                            <button type="button" className="icon-btn" aria-label={m.remove} title={m.remove} onClick={() => state.remove(id)}>
                                <Icon name="close" size={14} />
                            </button>
                        </div>
                        {/* How the card behaves, not columns of the record: how many records, what the card is called, the status they end in. */}
                        <div className="inspector-controls">
                            {!node.existing && (
                                <>
                                    <label className="inspector-row" title={perParents.length > 0 ? m.countPerTitle(perParents) : m.countTitle}>
                                        <span>{m.count}</span>
                                        <span className="inspector-count">
                                            <DraftInput
                                                type="number"
                                                className="field-input card-count"
                                                aria-label={m.count}
                                                min={MIN_COUNT}
                                                max={MAX_COUNT}
                                                value={String(node.count)}
                                                aria-describedby={countHint}
                                                onCommit={(count) => {
                                                    state.setCount(id, Number(count));
                                                    setTyped({ node: id, text: count });
                                                }}
                                            />
                                            <span className="inspector-unit">{perParents.length > 0 ? m.countPer(perParents) : m.countTotal(node.count)}</span>
                                        </span>
                                    </label>
                                    <p id={countHint} className={clamped ? "inspector-hint alert" : "inspector-hint"} role={clamped ? "status" : undefined}>
                                        {clamped ? m.countClamped(clamped.entered, clamped.used) : m.countLimit(MIN_COUNT, MAX_COUNT)}
                                    </p>
                                </>
                            )}
                            <label className="inspector-row" title={m.nameTitle}>
                                <span>{m.nameRow}</span>
                                <DraftInput
                                    className="field-input"
                                    aria-label={m.nameLabel}
                                    placeholder={displayName(node.table)}
                                    value={node.alias ?? ""}
                                    onCommit={(alias) => state.setAlias(id, alias)}
                                />
                            </label>
                            {!node.existing && model.statuses.length > 0 && (
                                <div className="inspector-row" title={m.statusTitle}>
                                    <span>{m.status}</span>
                                    <Select
                                        className="field-input"
                                        label={m.status}
                                        value={node.status ? `${node.status.state}|${node.status.reason}` : ""}
                                        options={[
                                            { value: "", label: m.statusDefault },
                                            ...model.statuses.map((c) => ({ value: `${c.state}|${c.reason}`, label: `${c.stateLabel}: ${c.reasonLabel}` })),
                                        ]}
                                        onChange={(next) => {
                                            const [stateCode = "", reasonCode = ""] = next.split("|");
                                            state.setStatus(id, next ? { state: Number(stateCode), reason: Number(reasonCode) } : null);
                                        }}
                                    />
                                </div>
                            )}
                            <label className="inspector-row inspector-existing" title={m.existingTitle}>
                                <span>{m.existingToggle}</span>
                                <input type="checkbox" checked={node.existing !== undefined} onChange={(e) => state.useExisting(id, e.target.checked)} />
                            </label>
                            {node.existing && <ExistingRecordFields plan={plan} nodeId={id} existing={node.existing} table={table} />}
                        </div>

                        {!node.existing && (
                            <>
                                <h3 className="inspector-section">{t.lookups}</h3>
                                {failed && <p className="inspector-note">{m.lookupsFailed}</p>}
                                {/* Said only once the table is known: while its metadata loads, the list is empty for a moment. */}
                                {table && model.rows.length === 0 && addable.lookups.length === 0 && <p className="inspector-note">{t.noLookups}</p>}
                                {model.rows.length > 0 && (
                                    <ul className="inspector-list" aria-label={m.lookupsLabel}>
                                        {model.rows.map((row) => {
                                            const name = row.lookup?.displayName ?? row.column;
                                            const unknown = table?.lookups !== undefined && row.lookup === null;
                                            const edge = row.current;
                                            // A lookup to an existing record has no "for each": there is only one record to point to.
                                            const choosable = edge !== null && !scenario.nodes.find((n) => n.id === edge.to)?.existing;
                                            const each = edge !== null && multipliers.some((e) => e.id === edge.id);
                                            return (
                                                <li key={row.column} data-lookup={row.column} className="inspector-item">
                                                    <span className="inspector-name" title={name}>
                                                        <span className="name-text">{name}</span>
                                                        {row.required && <RequiredMark label={m.requiredTag} />}
                                                    </span>{" "}
                                                    {edge ? (
                                                        <span className="inspector-value" title={`→ ${labels[edge.to] ?? ""}`}>
                                                            → {labels[edge.to]}
                                                            {choosable && (
                                                                <span
                                                                    className={`lookup-mode ${each ? "each" : "spread"}`}
                                                                    title={each ? m.chipEachTitle : m.chipSpreadTitle}
                                                                >
                                                                    {each ? m.chipEach : m.chipSpread}
                                                                </span>
                                                            )}
                                                        </span>
                                                    ) : row.candidates.length > 0 ? (
                                                        <Select
                                                            className="field-input"
                                                            label={m.pickTarget(name)}
                                                            value=""
                                                            options={[
                                                                { value: "", label: m.pickTargetPlaceholder },
                                                                ...row.candidates.map((target) => ({
                                                                    value: target.id,
                                                                    label: labels[target.id] ?? target.table,
                                                                })),
                                                            ]}
                                                            onChange={(to) => state.connect(id, row.column, to)}
                                                        />
                                                    ) : (
                                                        <span className="lookup-hint">
                                                            {m.needCard(row.lookup?.targets.map((target) => displayName(target.table)).join(", ") ?? "")}
                                                        </span>
                                                    )}
                                                    {unknown && (
                                                        <span className="lookup-unknown" title={m.unknownLookupTitle}>
                                                            {m.unknownLookup}
                                                        </span>
                                                    )}
                                                    {/* A required lookup that is empty stays: it is unbound, never closed. */}
                                                    {(edge || !row.required) && (
                                                        <button
                                                            type="button"
                                                            className="icon-btn"
                                                            aria-label={m.unlink(name)}
                                                            title={m.unlinkTitle}
                                                            onClick={() => {
                                                                focusNext.current =
                                                                    edge && row.required ? `[data-lookup="${row.column}"] button` : "button.card-add-lookup";
                                                                state.hideLookup(id, row.column);
                                                            }}
                                                        >
                                                            <Icon name="close" size={12} />
                                                        </button>
                                                    )}
                                                    {edge && choosable && (
                                                        <p className="lookup-help">
                                                            {each
                                                                ? m.helpEach(node.count, labels[edge.to] ?? "", multipliers.length > 1)
                                                                : m.helpSpread(labels[edge.to] ?? "", totals.get(edge.to) ?? 0)}{" "}
                                                            <button
                                                                type="button"
                                                                className="link-btn"
                                                                aria-label={m.helpChangeLabel(name)}
                                                                onClick={() => state.selectLink({ kind: "lookup", edgeId: edge.id })}
                                                            >
                                                                {m.helpChange}
                                                            </button>
                                                        </p>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                                {addable.lookups.length > 0 && (
                                    <Select
                                        className="card-add card-add-lookup"
                                        label={m.addLookup}
                                        value=""
                                        options={[
                                            { value: "", label: m.addLookupPlaceholder },
                                            ...addable.lookups.map((l) => ({ value: l.column, label: l.displayName })),
                                        ]}
                                        onChange={(column) => {
                                            focusNext.current = `[data-lookup="${column}"] button`;
                                            state.showLookup(id, column);
                                        }}
                                    />
                                )}

                                <h3 className="inspector-section">{t.fields}</h3>
                                {model.fieldRows.length > 0 && (
                                    <ul className="inspector-list" aria-label={m.fieldsLabel}>
                                        {model.fieldRows.map(({ name, column }) => (
                                            <li key={name} data-field={name} className="inspector-item">
                                                <span className="inspector-name" title={name}>
                                                    {column?.displayName ?? name}
                                                </span>
                                                {column ? (
                                                    <FieldValue
                                                        column={column}
                                                        setting={node.fields[name]}
                                                        className="field-input"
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
                                                    className="icon-btn"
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
                                {addable.fields.length > 0 && (
                                    <Select
                                        className="card-add card-add-field"
                                        label={m.addField}
                                        value=""
                                        options={[
                                            { value: "", label: m.addFieldPlaceholder },
                                            ...addable.fields.map((c) => ({ value: c.logicalName, label: `${c.displayName} (${c.logicalName})` })),
                                        ]}
                                        onChange={(column) => {
                                            focusNext.current = `[data-field="${column}"] input, [data-field="${column}"] button`;
                                            state.setField(id, column, { kind: "generated" });
                                        }}
                                    />
                                )}
                            </>
                        )}
                        <Associations plan={plan} nodeId={id} labels={labels} />
                    </div>
                )}
            </aside>
        </>
    );
}

interface ExistingRecordFieldsProps {
    plan: PlanStore;
    nodeId: string;
    existing: ExistingRecord;
    table: TableDetail | undefined;
}

/** How the existing record is found: a column of its table and the value it has there. The first match is used. */
function ExistingRecordFields({ plan, nodeId, existing, table }: ExistingRecordFieldsProps) {
    const m = useMessages().card;
    const state = plan.getState();
    const columns = findableColumns(table);
    const column = columns.find((c) => c.logicalName === existing.column);
    return (
        <>
            <div className="inspector-row" title={m.existingFirst}>
                <span>{m.existingColumn}</span>
                <Select
                    className="field-input"
                    label={m.existingColumn}
                    value={existing.column ?? ""}
                    options={[
                        { value: "", label: m.existingColumnPlaceholder },
                        ...columns.map((c) => ({ value: c.logicalName, label: `${c.displayName} (${c.logicalName})` })),
                    ]}
                    onChange={(next) => {
                        if (next) state.setExisting(nodeId, next, null);
                    }}
                />
            </div>
            {column && (
                <div className="inspector-row" title={m.existingFirst}>
                    <span>{m.existingValue}</span>
                    <FieldValue
                        column={column}
                        setting={existing.value === null ? undefined : { kind: "fixed", value: existing.value }}
                        className="field-input"
                        plain
                        onChange={(setting) => state.setExisting(nodeId, column.logicalName, setting?.kind === "fixed" ? setting.value : null)}
                    />
                </div>
            )}
            <div className="inspector-row" title={m.poolTitle}>
                <span>{m.poolSize}</span>
                <DraftInput
                    className="field-input"
                    type="number"
                    min={1}
                    max={MAX_POOL}
                    aria-label={m.poolSize}
                    value={String(existing.pool?.size ?? 1)}
                    onCommit={(text) => state.setPool(nodeId, Number(text), existing.pool?.order ?? "turn")}
                />
            </div>
            {existing.pool && (
                <div className="inspector-row" title={m.poolTitle}>
                    <span>{m.poolOrder}</span>
                    <Select
                        className="field-input"
                        label={m.poolOrder}
                        value={existing.pool.order}
                        options={[
                            { value: "turn", label: m.poolTurn },
                            { value: "random", label: m.poolRandom },
                        ]}
                        onChange={(order) => state.setPool(nodeId, existing.pool?.size ?? 1, order === "random" ? "random" : "turn")}
                    />
                </div>
            )}
        </>
    );
}
