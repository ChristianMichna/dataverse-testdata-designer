import { useMemo, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { previewRun, type GeneratedValue } from "../../core/generate";
import type { ColumnInfo } from "../../core/metadata";
import { recordTotals } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";

/** Large cards show only their first records; the run creates all of them. */
const SHOWN_RECORDS = 100;

interface PreviewPanelProps {
    plan: PlanStore;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

/** The data preview tab: the records the selected card would create, computed without Dataverse. */
export function PreviewPanel({ plan, labels }: PreviewPanelProps) {
    const m = useMessages().preview;
    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const seed = useStore(plan, (s) => s.seed);
    const selected = useStore(plan, (s) => s.selected);
    const [now] = useState(() => new Date());
    const preview = useMemo(() => previewRun(scenario, tables, { seed, now, maxPerCard: SHOWN_RECORDS }), [scenario, tables, seed, now]);

    const node = scenario.nodes.find((n) => n.id === selected);
    const detail = node && tables[node.table];
    if (!node || !detail) return <p className="dock-note">{m.pickCard}</p>;
    if (node.existing) return <p className="dock-note">{m.existing}</p>;

    const records = preview.records.filter((r) => r.nodeId === node.id);
    const total = recordTotals(scenario).get(node.id) ?? 0;
    const valueColumns = detail.columns.filter((c) => records.some((r) => c.logicalName in r.values));
    const lookups = detail.lookups.filter((l) => records.some((r) => l.column in r.links));
    const label = labels[node.id] ?? node.table;

    return (
        <>
            <div className="dock-filters">
                <span className="preview-run">{m.runId(preview.runId)}</span>
                <button type="button" className="btn" onClick={() => plan.getState().reseed()}>
                    {m.reroll}
                </button>
                {total > records.length && <span className="preview-limit">{m.showing(records.length, total)}</span>}
            </div>
            <div className="fields-scroll">
                <table className="fields" aria-label={m.tableLabel(label)}>
                    <thead>
                        <tr>
                            <th scope="col">#</th>
                            {valueColumns.map((c) => (
                                <th key={c.logicalName} scope="col">
                                    {c.displayName}
                                </th>
                            ))}
                            {lookups.map((l) => (
                                <th key={l.column} scope="col">
                                    {l.displayName}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {records.map((r) => (
                            <tr key={r.number}>
                                <td className="mono">{r.number}</td>
                                {valueColumns.map((c) => (
                                    <td key={c.logicalName} className="mono">
                                        {formatValue(c, r.values[c.logicalName])}
                                    </td>
                                ))}
                                {lookups.map((l) => {
                                    const link = r.links[l.column];
                                    return <td key={l.column}>{link ? `${labels[link.nodeId] ?? ""} ${link.number}` : ""}</td>;
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </>
    );
}

/** A value as the user knows it: option labels for choices and yes/no columns. */
function formatValue(column: ColumnInfo, value: GeneratedValue | undefined): string {
    if (value === undefined) return "";
    if (column.type === "boolean") return value ? column.trueOption.label : column.falseOption.label;
    if (column.type === "choice") return column.options.find((o) => o.value === value)?.label ?? String(value);
    return String(value);
}
