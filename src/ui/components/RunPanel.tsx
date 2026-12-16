import { useStore } from "zustand";
import type { RunStore } from "../../app/runStore";
import type { RunEvent } from "../../core/run";
import { Icon } from "./Icon";

interface RunPanelProps {
    run: RunStore;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

const recordName = (event: RunEvent, labels: Record<string, string>) => `${labels[event.nodeId] ?? event.nodeId} ${String(event.number)}`;

/** The Lauf tab: progress of the current run, every failed or skipped record and the records created last. */
export function RunPanel({ run, labels }: RunPanelProps) {
    const state = useStore(run);
    if (state.status === "idle") return <p className="dock-note">Noch kein Lauf. „Lauf starten“ legt die Datensätze der Vorschau an.</p>;

    const phase = state.status === "running" ? "Läuft" : state.result?.aborted ? "Abgebrochen" : "Fertig";
    return (
        <>
            <div className="dock-filters">
                <span className="preview-run">Lauf-ID {state.runId}</span>
                <span className="run-phase">{phase}</span>
                <span role="status">
                    {state.created} von {state.total} angelegt
                </span>
                {state.status === "running" && (
                    <button type="button" className="btn" onClick={() => state.abort()}>
                        Abbrechen
                    </button>
                )}
            </div>
            <div className="fields-scroll">
                {state.failures.length > 0 && (
                    <ul className="problems" aria-label="Fehler">
                        {state.failures.map((event) => (
                            <li key={`${event.nodeId}#${String(event.number)}`} className="problem">
                                <Icon name="alert" size={14} />
                                <span className="problem-card">{recordName(event, labels)}:</span>{" "}
                                {event.outcome === "skipped" ? "übersprungen, weil ein verknüpfter Datensatz fehlt." : event.message}
                            </li>
                        ))}
                    </ul>
                )}
                <ul className="run-log" aria-label="Zuletzt angelegt">
                    {state.recent.map((event) => (
                        <li key={event.id}>
                            <span>{recordName(event, labels)}</span>
                            <code>{event.id}</code>
                        </li>
                    ))}
                </ul>
            </div>
        </>
    );
}
