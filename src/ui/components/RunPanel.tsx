import { useStore } from "zustand";
import type { EnvironmentInfo } from "../../core/ports";
import type { RunStore } from "../../app/runStore";
import type { CreatedEvent, FailureEvent, RunEvent } from "../../core/run";
import type { Messages } from "../i18n";
import { useMessages } from "../i18n/useMessages";
import { failureHint } from "../failureHint";
import { ContinueRun } from "./ContinueRun";
import { Icon } from "./Icon";
import { ReadBack } from "./ReadBack";

interface RunPanelProps {
    run: RunStore;
    /** Card labels by node id. */
    labels: Record<string, string>;
    /** Opens the cleanup tab, where the finished run's records can be removed. */
    onOpenCleanup: () => void;
    /** Selects a card on the canvas, so the failed record's card can be fixed. */
    onSelect: (nodeId: string) => void;
    /** Where the tool is connected, for continuing a run. */
    environment: EnvironmentInfo | null;
}

const recordName = (event: RunEvent, labels: Record<string, string>) => `${labels[event.nodeId] ?? event.nodeId} ${String(event.number)}`;

/** A created record by the name it got in Dataverse (as the run log shows it); the card and its number when the table has no prefix column. */
const createdName = (event: CreatedEvent, labels: Record<string, string>) => event.name ?? recordName(event, labels);

function failureText(event: FailureEvent, m: Messages["run"], labels: Record<string, string>): string {
    if (event.outcome === "skipped") return event.link ? m.linksGivenUp(event.link.relationship) : m.skipped;
    if (event.link)
        return m.linkFailed(
            `${labels[event.link.otherNodeId] ?? event.link.otherNodeId} ${String(event.link.otherNumber)}`,
            event.link.relationship,
            event.message,
        );
    return event.id ? m.statusNotSet(event.message) : event.message;
}

/** The run tab: progress of the current run, every failed or skipped record and the records created last. */
export function RunPanel({ run, labels, onOpenCleanup, onSelect, environment }: RunPanelProps) {
    const messages = useMessages();
    const m = messages.run;
    const state = useStore(run);
    if (state.status === "idle") return <p className="dock-note">{m.idle}</p>;

    const linked = state.result?.associated ?? 0;
    const succeeded = state.status === "finished" && !state.error && !state.result?.aborted && state.result?.failed === 0 && state.result.skipped === 0;
    const phase = state.status === "running" ? m.phases.running : state.error ? m.phases.failed : state.result?.aborted ? m.phases.aborted : m.phases.done;
    return (
        <>
            <div className="dock-filters">
                <span className="preview-run">{messages.preview.runId(state.runId ?? "")}</span>
                <span className={succeeded ? "run-phase done" : state.status === "finished" ? "run-phase failed" : "run-phase"}>
                    {state.status === "finished" && <Icon name={succeeded ? "check" : "alert"} size={14} />}
                    {phase}
                </span>
                <progress
                    className={succeeded ? "run-progress done" : "run-progress"}
                    aria-label={m.progressLabel}
                    max={Math.max(state.total, 1)}
                    value={state.created}
                />
                <span role="status" aria-live="polite">
                    {linked > 0 ? m.progressWithLinks(state.created, state.total, linked) : m.progress(state.created, state.total)}
                </span>
                {state.status === "running" && (
                    <button type="button" className="btn" onClick={() => state.abort()}>
                        {m.abort}
                    </button>
                )}
                <ContinueRun run={run} environment={environment} />
                {state.status === "finished" && state.created > 0 && (
                    <button type="button" className="btn run-cleanup" onClick={onOpenCleanup}>
                        {m.cleanUpRun}
                    </button>
                )}
            </div>
            <div className="fields-scroll">
                {state.error && (
                    <p className="dock-note" role="alert">
                        {m.interrupted(state.error)}
                    </p>
                )}
                {state.failures.length > 0 && (
                    <ul className="problems" aria-label={m.failuresLabel}>
                        {state.failures.map((event, index) => {
                            // A failed link is not about a column of the card, so the hints for values and columns do not fit it.
                            const hint = event.outcome === "failed" && !event.link ? failureHint(event.message, m) : null;
                            return (
                                <li key={`${event.nodeId}#${String(event.number)}#${String(index)}`} className="problem static">
                                    <Icon name="alert" size={14} />
                                    <span className="problem-body">
                                        <span>
                                            <span className="problem-card">{recordName(event, labels)}:</span> {failureText(event, m, labels)}
                                        </span>
                                        {hint && <span className="problem-hint">{hint}</span>}
                                    </span>
                                    {/* A card that was deleted since the run has nothing to show. */}
                                    {labels[event.nodeId] && (
                                        <button
                                            type="button"
                                            className="btn"
                                            aria-label={m.showCardFor(recordName(event, labels))}
                                            onClick={() => onSelect(event.nodeId)}
                                        >
                                            {m.showCard}
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
                <ReadBack run={run} labels={labels} />
                <ul className="run-log" aria-label={m.recentLabel}>
                    {state.recent.map((event) => (
                        <li key={event.id}>
                            <span>{createdName(event, labels)}</span>
                            <code>{event.id}</code>
                        </li>
                    ))}
                </ul>
            </div>
        </>
    );
}
