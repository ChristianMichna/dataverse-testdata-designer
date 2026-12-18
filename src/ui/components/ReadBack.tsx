import { useStore } from "zustand";
import type { RunStore } from "../../app/runStore";
import { hasComputedColumns } from "../../core/run";
import { useMessages } from "../i18n/useMessages";

interface ReadBackProps {
    run: RunStore;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

/** A value as Dataverse answered it (raw: a choice is its number, a date its ISO text): nothing yet (null) is a dash. */
function shown(value: unknown, none: string): string {
    if (value === null || value === undefined) return none;
    if (typeof value === "string") return value;
    return JSON.stringify(value);
}

/**
 * After a run: what Dataverse worked out itself for the records the run created (calculated and rollup columns), read from
 * the environment on request. Nothing is shown for a plan whose tables have no such columns.
 */
export function ReadBack({ run, labels }: ReadBackProps) {
    const m = useMessages().run.readBack;
    const ran = useStore(run, (s) => s.ran);
    const status = useStore(run, (s) => s.status);
    const created = useStore(run, (s) => s.created);
    const reading = useStore(run, (s) => s.readBack);
    const gone = useStore(run, (s) => s.recordsGone);
    if (status !== "finished" || !ran || created === 0 || gone) return null;
    if (!hasComputedColumns(ran.scenario, ran.tables)) return null;
    const busy = reading.status === "reading";
    return (
        <section className="read-back" aria-label={m.label}>
            <div className="dock-filters">
                <span>{m.intro}</span>
                <button type="button" className="btn" disabled={busy} onClick={() => void run.getState().readComputed(false)}>
                    {m.read}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => void run.getState().readComputed(true)}>
                    {m.recalculate}
                </button>
                <span className="muted">{m.recalculateTitle}</span>
            </div>
            <p role="status">{reading.status === "reading" ? m.reading : ""}</p>
            {reading.status === "done" && (
                <>
                    {reading.result.problems.length > 0 && (
                        <ul className="problems" aria-label={m.problemsLabel}>
                            {reading.result.problems.map((p) => (
                                <li key={`${p.nodeId}-${String(p.number)}-${p.step}-${p.column ?? ""}`} className="problem static">
                                    {m.problem(labels[p.nodeId] ?? p.nodeId, p.number, p.step, p.column ?? "", p.reason)}
                                </li>
                            ))}
                        </ul>
                    )}
                    {reading.result.cards.map((card) => (
                        <table key={card.nodeId} className="fields-table" aria-label={m.cardLabel(labels[card.nodeId] ?? card.nodeId)}>
                            <caption>{m.caption(labels[card.nodeId] ?? card.nodeId, card.records.length, card.created)}</caption>
                            <thead>
                                <tr>
                                    <th scope="col">{m.record}</th>
                                    {card.columns.map((c) => (
                                        <th key={c.logicalName} scope="col" title={c.logicalName}>
                                            {c.displayName} <span className="muted">({m.kinds[c.computed]})</span>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {card.records.map((record) => (
                                    <tr key={record.id}>
                                        <th scope="row">{record.number}</th>
                                        {card.columns.map((c) => (
                                            <td key={c.logicalName}>{shown(record.values[c.logicalName], m.none)}</td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ))}
                </>
            )}
        </section>
    );
}
