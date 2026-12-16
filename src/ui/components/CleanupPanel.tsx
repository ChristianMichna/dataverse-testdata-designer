import { useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import { cleanupQueries } from "../../core/plan";
import type { Clipboard } from "../../core/ports";

interface CleanupPanelProps {
    plan: PlanStore;
    run: RunStore;
    clipboard: Clipboard;
    tableName: (table: string) => string;
}

/**
 * The Aufräumen tab: one FetchXML per table for a D365 bulk-delete job, in the order the jobs
 * should run. The tool never deletes anything itself.
 */
export function CleanupPanel({ plan, run, clipboard, tableName }: CleanupPanelProps) {
    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const lastRunId = useStore(run, (s) => s.runId);
    const ran = useStore(run, (s) => s.ran);
    const [allRuns, setAllRuns] = useState(false);
    /** The query last copied, or the one whose copy failed. */
    const [copy, setCopy] = useState<{ fetchXml: string; ok: boolean } | null>(null);
    if (scenario.nodes.length === 0 && !ran) return <p className="dock-note">Noch keine Karten auf der Fläche.</p>;

    // The last run is cleaned up with the plan it ran, even when the plan has changed since.
    const queries = !allRuns && ran && lastRunId ? cleanupQueries(ran.scenario, ran.tables, lastRunId) : cleanupQueries(scenario, tables, null);
    const copyQuery = (fetchXml: string) => {
        clipboard.copyText(fetchXml).then(
            () => setCopy({ fetchXml, ok: true }),
            () => setCopy({ fetchXml, ok: false }),
        );
    };
    const copyLabel = (fetchXml: string) => (copy?.fetchXml !== fetchXml ? "Kopieren" : copy.ok ? "Kopiert" : "Kopieren fehlgeschlagen");

    return (
        <>
            <div className="dock-filters">
                <span>Ein Massenlöschauftrag je Tabelle, in dieser Reihenfolge.</span>
                {lastRunId && (
                    <div className="cleanup-scope" role="radiogroup" aria-label="Welche Datensätze">
                        <label>
                            <input type="radio" name="cleanup-scope" checked={!allRuns} onChange={() => setAllRuns(false)} />
                            Letzter Lauf {lastRunId}
                        </label>
                        <label>
                            <input type="radio" name="cleanup-scope" checked={allRuns} onChange={() => setAllRuns(true)} />
                            Alle Läufe
                        </label>
                    </div>
                )}
            </div>
            <ol className="cleanup-steps fields-scroll" aria-label="Löschreihenfolge">
                {queries.map((q, index) => (
                    <li key={q.table}>
                        <div className="cleanup-head">
                            <h3>
                                {index + 1}. {tableName(q.table)}
                            </h3>
                            <code>
                                {q.table} · {q.column}
                            </code>
                            <button
                                type="button"
                                className="btn"
                                aria-label={`FetchXML für ${tableName(q.table)} kopieren`}
                                onClick={() => copyQuery(q.fetchXml)}
                            >
                                {copyLabel(q.fetchXml)}
                            </button>
                        </div>
                        <pre>{q.fetchXml}</pre>
                    </li>
                ))}
            </ol>
        </>
    );
}
