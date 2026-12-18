import { useStore } from "zustand";
import type { RunStore } from "../../app/runStore";
import { computedColumnsOf } from "../../core/run";
import { useMessages } from "../i18n/useMessages";

interface ReadBackProps {
    run: RunStore;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

/** A value as Dataverse answered it: nothing yet (null) is a dash, anything else as JSON. */
function shown(value: unknown, none: string): string {
    if (value === null || value === undefined) return none;
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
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
    if (status !== "finished" || !ran || created === 0) return null;
    const hasComputed = ran.scenario.nodes.some((n) => {
        const detail = ran.tables[n.table];
        return detail !== undefined && computedColumnsOf(detail).length > 0;
    });
    if (!hasComputed) return null;
    const busy = reading.status === "reading";
    return (
        <section className="read-back" aria-label={m.label}>
            <div className="dock-filters">
                <span>{m.intro}</span>
                <button type="button" className="btn" disabled={busy} onClick={() => void run.getState().readComputed(false)}>
                    {m.read}
                </button>
                <button type="button" className="btn" disabled={busy} title={m.recalculateTitle} onClick={() => void run.getState().readComputed(true)}>
                    {m.recalculate}
                </button>
            </div>
            <div role="status">
                {reading.status === "reading" && <p>{m.reading}</p>}
                {reading.status === "failed" && <p role="alert">{m.failed(reading.error)}</p>}
            </div>
            {reading.status === "done" && (
                <>
                    {reading.result.problems.length > 0 && (
                        <ul className="problems" aria-label={m.problemsLabel}>
                            {reading.result.problems.map((p) => (
                                <li key={p} className="problem static">
                                    {p}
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
