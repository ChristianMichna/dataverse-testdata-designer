import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { RunStore } from "../../app/runStore";
import type { EnvironmentInfo } from "../../core/ports";
import { useMessages } from "../i18n/useMessages";

interface ContinueRunProps {
    run: RunStore;
    /** Where the tool is connected now: a run is continued only where it started. */
    environment: EnvironmentInfo | null;
}

/**
 * "Continue run" for a run that was aborted, interrupted or had failed records, with a confirmation like the run's own:
 * it names the environment, and Cancel has the focus. Nothing is shown when the run is complete.
 */
export function ContinueRun({ run, environment }: ContinueRunProps) {
    const m = useMessages().run;
    const resumable = useStore(run, (s) => s.status === "finished" && s.resumable);
    const missing = useStore(run, (s) => s.total - s.created);
    const startedIn = useStore(run, (s) => s.environmentUrl);
    const dialog = useRef<HTMLDialogElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    // The content exists only while the dialog is open, so the closed dialog adds no hidden text to the page.
    const [open, setOpen] = useState(false);
    if (!resumable) return null;
    const elsewhere = startedIn !== null && environment?.url !== startedIn;

    const openDialog = () => {
        flushSync(() => setOpen(true));
        dialog.current?.showModal();
        cancel.current?.focus();
    };
    const onClose = () => {
        setOpen(false);
        const confirmed = dialog.current?.returnValue === "continue";
        if (dialog.current) dialog.current.returnValue = "";
        if (confirmed) void run.getState().resume(environment?.url);
    };
    const [before, after] = m.continueBody(missing);
    return (
        <>
            <button type="button" className="btn" onClick={openDialog}>
                {m.continueRun}
            </button>
            <dialog ref={dialog} className="confirm" aria-labelledby="run-continue-title" onClose={onClose}>
                {open && (
                    <>
                        <h1 id="run-continue-title">{m.continueTitle}</h1>
                        <p>
                            {before}
                            <strong>{environment?.name ?? m.blocked.notConnected}</strong>
                            {after}
                        </p>
                        {elsewhere && (
                            <p className="confirm-warning" role="alert">
                                {m.continueElsewhere(startedIn)}
                            </p>
                        )}
                        <p className="confirm-hint">{m.continueHint}</p>
                        <div className="confirm-actions">
                            <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close("")}>
                                {m.cancel}
                            </button>
                            <button
                                type="button"
                                className="btn primary"
                                disabled={elsewhere || environment === null}
                                onClick={() => dialog.current?.close("continue")}
                            >
                                {m.continueConfirm}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
