import { useStore } from "zustand";
import type { AgentSession } from "../../app/agentSession";
import { useMessages } from "../i18n/useMessages";

/** The note above the plan while an AI waits for the user: its plan, a refused plan or the answer that went back. */
export function AgentBanner({ session }: { session: AgentSession }) {
    const m = useMessages();
    const status = useStore(session, (s) => s.status);
    const error = useStore(session, (s) => s.error);
    if (status === "none") return null;

    return (
        <section className="agent-banner" aria-label={m.agent.label}>
            {status === "proposed" && (
                <>
                    <p>{m.agent.proposed}</p>
                    <button type="button" className="btn" onClick={() => void session.getState().decline()}>
                        {m.agent.discard}
                    </button>
                </>
            )}
            {status === "invalid" && <p role="alert">{m.agent.invalid(error ?? "")}</p>}
            {status === "answered" && <p>{m.agent.answered}</p>}
        </section>
    );
}
