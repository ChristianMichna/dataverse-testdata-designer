import { useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import { cleanupQueries, runPrefixPattern } from "../../core/plan";
import type { Clipboard } from "../../core/ports";
import { useMessages } from "../i18n/useMessages";

interface CleanupPanelProps {
    plan: PlanStore;
    run: RunStore;
    clipboard: Clipboard;
    tableName: (table: string) => string;
}

/**
 * The cleanup tab: one FetchXML per table for a D365 bulk-delete job, in the order the jobs
 * should run. The tool never deletes anything itself.
 */
export function CleanupPanel({ plan, run, clipboard, tableName }: CleanupPanelProps) {
    const m = useMessages().cleanup;
    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const lastRunId = useStore(run, (s) => s.runId);
    const ran = useStore(run, (s) => s.ran);
    const [allRuns, setAllRuns] = useState(false);
    /** The query last copied, or the one whose copy failed. */
    const [copy, setCopy] = useState<{ fetchXml: string; ok: boolean } | null>(null);
    /** Every query in one text, for the button that copies them all. */
    const [copiedAll, setCopiedAll] = useState<boolean | null>(null);
    if (scenario.nodes.length === 0 && !ran) return <p className="dock-note">{m.noCards}</p>;

    // The last run is cleaned up with the plan it ran, even when the plan has changed since.
    const ofLastRun = !allRuns && ran !== null && lastRunId !== null;
    const queries = ofLastRun ? cleanupQueries(ran.scenario, ran.tables, lastRunId) : cleanupQueries(scenario, tables, null);
    const copyQuery = (fetchXml: string) => {
        clipboard.copyText(fetchXml).then(
            () => setCopy({ fetchXml, ok: true }),
            () => setCopy({ fetchXml, ok: false }),
        );
    };
    const copyAll = () => {
        // Each query gets a comment with its table, so the text still says which job it belongs to.
        const text = queries.map((q, index) => `<!-- ${index + 1}. ${q.table} -->\n${q.fetchXml}`).join("\n\n");
        clipboard.copyText(text).then(
            () => setCopiedAll(true),
            () => setCopiedAll(false),
        );
    };
    const copyLabel = (fetchXml: string) => (copy?.fetchXml !== fetchXml ? m.copy : copy.ok ? m.copied : m.copyFailed);

    return (
        <>
            <div className="dock-filters">
                <span>{m.intro}</span>
                <button type="button" className="btn" aria-label={m.copyAllLabel} onClick={copyAll}>
                    {copiedAll === null ? m.copyAll : copiedAll ? m.copied : m.copyFailed}
                </button>
                {lastRunId && (
                    <div className="cleanup-scope" role="radiogroup" aria-label={m.scopeLabel}>
                        <label>
                            <input type="radio" name="cleanup-scope" checked={!allRuns} onChange={() => setAllRuns(false)} />
                            {m.lastRun(lastRunId)}
                        </label>
                        <label>
                            <input type="radio" name="cleanup-scope" checked={allRuns} onChange={() => setAllRuns(true)} />
                            {m.allRuns}
                        </label>
                    </div>
                )}
            </div>
            <p className="cleanup-scope-note">{ofLastRun ? m.scopeRun(runPrefixPattern(lastRunId)) : m.scopeAll(runPrefixPattern(null))}</p>
            <details className="cleanup-help">
                <summary>{m.helpTitle}</summary>
                <ol>
                    {m.help.map((step) => (
                        <li key={step}>{step}</li>
                    ))}
                </ol>
            </details>
            <ol className="cleanup-steps fields-scroll" aria-label={m.orderLabel}>
                {queries.map((q, index) => (
                    <li key={q.table}>
                        <div className="cleanup-head">
                            <h3>
                                {index + 1}. {tableName(q.table)}
                            </h3>
                            <code>
                                {q.table} · {q.column}
                            </code>
                            <button type="button" className="btn" aria-label={m.copyQuery(tableName(q.table))} onClick={() => copyQuery(q.fetchXml)}>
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
