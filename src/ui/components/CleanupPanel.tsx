import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { CleanupStore } from "../../app/cleanupStore";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import { cleanupQueries, runPrefixPattern } from "../../core/plan";
import type { Clipboard, EnvironmentInfo } from "../../core/ports";
import { useMessages } from "../i18n/useMessages";

interface CleanupPanelProps {
    plan: PlanStore;
    run: RunStore;
    cleanup: CleanupStore;
    /** Named in the confirmation, so it is clear where the records are deleted. */
    environment: EnvironmentInfo | null;
    clipboard: Clipboard;
    tableName: (table: string) => string;
}

/**
 * The cleanup tab: one FetchXML per table for a D365 bulk-delete job, in the order the jobs
 * should run. The tool deletes only after a confirmation: the records of the last run, or through one bulk-delete job.
 */
export function CleanupPanel({ plan, run, cleanup, environment, clipboard, tableName }: CleanupPanelProps) {
    const m = useMessages().cleanup;
    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const lastRunId = useStore(run, (s) => s.runId);
    const ran = useStore(run, (s) => s.ran);
    const [allRuns, setAllRuns] = useState(false);
    const runStatus = useStore(run, (s) => s.status);
    const created = useStore(run, (s) => s.records.length + s.failures.filter((f) => f.outcome === "failed" && f.id).length);
    const deleting = useStore(cleanup, (s) => s.deleting);
    const job = useStore(cleanup, (s) => s.job);
    const dialog = useRef<HTMLDialogElement>(null);
    const cancelButton = useRef<HTMLButtonElement>(null);
    /** What the open confirmation is about; the dialog's content exists only while it is open. */
    const [pending, setPending] = useState<"job" | "delete" | null>(null);
    /** The query last copied, or the one whose copy failed. */
    const [copy, setCopy] = useState<{ fetchXml: string; ok: boolean } | null>(null);
    /** Every query in one text, for the button that copies them all. */
    const [copiedAll, setCopiedAll] = useState<boolean | null>(null);
    if (scenario.nodes.length === 0 && !ran) return <p className="dock-note">{m.noCards}</p>;

    // The last run is cleaned up with the plan it ran, even when the plan has changed since.
    const ofLastRun = !allRuns && ran !== null && lastRunId !== null;
    const queries = ofLastRun ? cleanupQueries(ran.scenario, ran.tables, lastRunId) : cleanupQueries(scenario, tables, null);
    const ask = (what: "job" | "delete") => {
        // Cancel gets the focus, so Enter alone never deletes.
        flushSync(() => setPending(what));
        dialog.current?.showModal();
        cancelButton.current?.focus();
    };
    const onClose = () => {
        const confirmed = dialog.current?.returnValue === "confirm";
        const what = pending;
        if (dialog.current) dialog.current.returnValue = "";
        setPending(null);
        if (!confirmed) return;
        if (what === "job")
            void cleanup.getState().createBulkDeleteJob(ofLastRun ? ran.scenario : scenario, ofLastRun ? ran.tables : tables, ofLastRun ? lastRunId : null);
        else void cleanup.getState().deleteLastRun();
    };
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
            <div className="cleanup-direct">
                <span className="label">{m.directTitle}</span>
                <button type="button" className="btn" onClick={() => ask("job")} disabled={queries.length === 0 || job.status === "creating"}>
                    {m.createJob}
                </button>
                {ofLastRun && created > 0 && runStatus === "finished" && (
                    <button type="button" className="btn" onClick={() => ask("delete")} disabled={deleting.status === "running"}>
                        {m.deleteRun}
                    </button>
                )}
                {deleting.status === "running" && (
                    <button type="button" className="btn" onClick={() => cleanup.getState().abortDelete()}>
                        {m.abortDelete}
                    </button>
                )}
            </div>
            <div role="status" className="cleanup-status">
                {job.status === "created" && <p>{m.jobCreated(job.name ?? "")}</p>}
                {job.status === "failed" && <p role="alert">{m.jobFailed(job.error ?? "")}</p>}
                {deleting.status === "running" && <p>{m.deleting(deleting.deleted + deleting.failed, deleting.total)}</p>}
                {deleting.status === "finished" && deleting.result && (
                    <>
                        <p>
                            {m.deleted(deleting.result.deleted, deleting.result.failed.length)} {deleting.result.aborted && m.deleteAborted}
                        </p>
                        {deleting.result.failed.length > 0 && (
                            <ul>
                                {deleting.result.failed.slice(0, 20).map((f) => (
                                    <li key={f.id}>{m.deleteFailedItem(`${tableName(f.table)} ${f.id}`, f.message)}</li>
                                ))}
                            </ul>
                        )}
                    </>
                )}
                {deleting.error && <p role="alert">{deleting.error}</p>}
            </div>
            <dialog ref={dialog} className="confirm" aria-labelledby="cleanup-confirm-title" onClose={onClose}>
                {pending && (
                    <>
                        <h1 id="cleanup-confirm-title">{pending === "job" ? m.createJobTitle : m.deleteTitle}</h1>
                        <p>
                            {pending === "job"
                                ? m.createJobBody(ofLastRun ? runPrefixPattern(lastRunId) : runPrefixPattern(null), queries.length)
                                : m.deleteBody(created)}
                        </p>
                        <p className="confirm-env">
                            <span className="label">{m.environmentIs}</span> <strong>{environment?.name}</strong>
                            {environment?.stage && <span className="env-stage">{environment.stage}</span>}
                            <code className="confirm-url">{environment?.url}</code>
                        </p>
                        <div className="confirm-actions">
                            <button ref={cancelButton} type="button" className="btn" onClick={() => dialog.current?.close("")}>
                                {m.cancel}
                            </button>
                            <button type="button" className="btn primary" onClick={() => dialog.current?.close("confirm")}>
                                {pending === "job" ? m.createJobConfirm : m.deleteConfirm}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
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
