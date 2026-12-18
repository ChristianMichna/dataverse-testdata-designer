import { useStore } from "zustand";
import type { AgentSession } from "../../app/agentSession";
import type { EnvironmentInfo } from "../../core/ports";
import { useMessages } from "../i18n/useMessages";

/** The note above the plan while an AI is involved: its plan, the run for it, a refused plan or the answer that went back. */
export function AgentBanner({ session, environment }: { session: AgentSession; environment: EnvironmentInfo | null }) {
    const m = useMessages();
    const status = useStore(session, (s) => s.status);
    const error = useStore(session, (s) => s.error) ?? "";
    const cleanupRunId = useStore(session, (s) => s.cleanupRunId) ?? "";
    if (status === "none") return null;

    const text = {
        proposed: m.agent.proposed,
        running: m.agent.running,
        cleanup: m.agent.cleanup(cleanupRunId, environment?.name ?? "", environment?.url ?? ""),
        answered: m.agent.answered,
        invalid: m.agent.invalid(error),
        failed: m.agent.failed(error),
    }[status];
    const isError = status === "invalid" || status === "failed";

    return (
        <div className="agent-banner" data-state={isError ? "error" : status} aria-label={m.agent.label} role={isError ? "alert" : "status"}>
            <p>{text}</p>
            {status === "cleanup" && (
                <button type="button" className="btn primary" disabled={environment === null} onClick={() => void session.getState().confirmCleanup()}>
                    {m.agent.createJob}
                </button>
            )}
            {(status === "proposed" || status === "cleanup") && (
                <button type="button" className="btn" onClick={() => void session.getState().decline()}>
                    {m.agent.discard}
                </button>
            )}
        </div>
    );
}
