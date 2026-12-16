import { useEffect, type RefObject } from "react";
import type { PlanStore } from "../../app/planStore";
import type { Position } from "../../core/plan";

/** True where the keys belong to the user's typing, not to the cards: fields, menus and dialogs. */
function isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.closest("input, textarea, select, [contenteditable], [role=combobox], [role=listbox], [role=dialog]") !== null;
}

/**
 * Ctrl/Cmd+C, V, D and A on the cards, like on a whiteboard. Paste lands at the mouse when it is over the
 * canvas (`pointer` holds the last position in flow coordinates, null outside), else beside the original.
 */
export function useCardShortcuts(store: PlanStore, pointer: RefObject<Position | null>) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || isTyping(e.target) || document.querySelector("[role=dialog]")) return;
            const state = store.getState();
            switch (e.key.toLowerCase()) {
                case "c":
                    // Text the user marked on the page keeps its normal copy.
                    if (!window.getSelection()?.isCollapsed) return;
                    state.copySelection();
                    return;
                case "v":
                    if (!state.clipboard) return;
                    e.preventDefault();
                    void state.paste(pointer.current ?? undefined);
                    return;
                case "d":
                    // The browser would bookmark the page.
                    e.preventDefault();
                    void state.duplicateSelection();
                    return;
                case "a":
                    if (state.scenario.nodes.length === 0) return;
                    e.preventDefault();
                    state.setSelection(state.scenario.nodes.map((n) => n.id));
                    return;
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [store, pointer]);
}
