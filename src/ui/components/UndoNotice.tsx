import { useEffect, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { focusArea } from "../focusAreas";
import { useMessages } from "../i18n/useMessages";

/** How long the offer to undo a removal stays on the canvas. */
const SHOWN_MS = 8000;

/** After cards were removed, a short line on the canvas with a button that brings them back. */
export function UndoNotice({ store }: { store: PlanStore }) {
    const m = useMessages().undo;
    const removed = useStore(store, (s) => s.removed);
    /** The removal the user no longer needs to be told about. */
    const [gone, setGone] = useState<number | null>(null);
    const id = removed?.id ?? null;
    useEffect(() => {
        if (id === null) return;
        const timer = setTimeout(() => setGone(id), SHOWN_MS);
        return () => clearTimeout(timer);
    }, [id]);
    return (
        // The live region exists before its text does, so a screen reader announces the removal.
        <div className="undo-notice nokey" aria-live="polite">
            {removed && removed.id !== gone && (
                <>
                    <span>{m.removed(removed.count)}</span>
                    <button
                        type="button"
                        className="btn"
                        onClick={() => {
                            store.getState().undo();
                            // The button disappears with the notice; the focus goes to the cards it brought back, not to the page.
                            requestAnimationFrame(() => focusArea("canvas"));
                        }}
                    >
                        {m.restore}
                    </button>
                </>
            )}
        </div>
    );
}
