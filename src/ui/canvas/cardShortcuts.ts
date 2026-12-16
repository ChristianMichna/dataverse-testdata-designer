import { useEffect } from "react";
import type { PlanStore } from "../../app/planStore";
import type { Position } from "../../core/plan";

/** True where the keys belong to the user's typing, not to the cards: fields and menus. */
function isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.closest('input, textarea, select, [contenteditable=true], [contenteditable=""], [role=combobox], [role=listbox]') !== null;
}

/**
 * Ctrl/Cmd+C, V, D and A on the cards, like on a whiteboard. The keys work wherever the focus is except in
 * fields, menus and dialogs. Paste lands at the mouse when it is over the canvas (`mousePosition` gives it in
 * flow coordinates, null outside), else beside the original.
 */
export function useCardShortcuts(store: PlanStore, mousePosition: () => Position | null) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || isTyping(e.target) || document.querySelector("[role=dialog]")) return;
            const state = store.getState();
            switch (e.key.toLowerCase()) {
                case "c":
                    // Text the user marked on the page keeps its normal copy.
                    if (window.getSelection()?.isCollapsed === false) return;
                    state.copySelection();
                    return;
                case "v":
                    if (!state.clipboard) return;
                    e.preventDefault();
                    void state.paste(mousePosition() ?? undefined);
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
    }, [store, mousePosition]);
}
