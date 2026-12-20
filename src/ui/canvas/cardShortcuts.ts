import { useEffect } from "react";
import type { PlanStore } from "../../app/planStore";
import type { Position } from "../../core/plan";
import { dialogOpen, menuOpen } from "../dialogOpen";

/** True where the keys belong to the user's typing, not to the cards: fields and menus. */
function isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.closest('input, textarea, select, [contenteditable=true], [contenteditable=""], [role=combobox], [role=listbox], [role=menu]') !== null;
}

/** True where the keys are not for the plan: typing, a dialog, or any open menu (even when the focus is elsewhere, the menu would stay open behind the change). */
function keysElsewhere(target: EventTarget | null): boolean {
    return isTyping(target) || dialogOpen() || menuOpen();
}

/**
 * Ctrl/Cmd+C, V, D and A on the cards, like on a whiteboard. The keys work wherever the focus is except in
 * fields, menus and dialogs. Paste lands at the mouse when it is over the canvas (`mousePosition` gives it in
 * flow coordinates, null outside), else beside the original.
 */
export function useCardShortcuts(store: PlanStore, mousePosition: () => Position | null) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || keysElsewhere(e.target)) return;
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

/**
 * Ctrl/Cmd+Shift+L tidies the cards up. Not in fields and menus, and not behind a dialog. (Ctrl+L, Ctrl+Shift+L belong to no
 * other command of the tool; the browser's own Ctrl+L, the address bar, has no Shift.)
 */
export function useTidyShortcut(tidy: () => void) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "l" || keysElsewhere(e.target)) return;
            e.preventDefault();
            tidy();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [tidy]);
}

/**
 * Shift+F10 and the context menu key open the canvas menu where the focus is on the canvas (the canvas itself or a card), at the
 * focused card or else at the top left of the canvas. `open` gets the point in window coordinates and the element that had the focus.
 */
export function useCanvasMenuKey(open: (at: { x: number; y: number }, returnTo: HTMLElement | null) => void) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const asked = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey);
            if (!asked || isTyping(e.target) || dialogOpen() || !(e.target instanceof HTMLElement)) return;
            const stage = e.target.closest<HTMLElement>("[data-area=canvas]");
            if (!stage) return;
            e.preventDefault();
            const card = e.target.closest<HTMLElement>(".react-flow__node");
            const rect = (card ?? stage).getBoundingClientRect();
            open(card ? { x: rect.left + 16, y: rect.bottom - 4 } : { x: rect.left + 32, y: rect.top + 32 }, e.target);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open]);
}

/**
 * Ctrl/Cmd+Z undoes the last change of the plan, Ctrl/Cmd+Shift+Z and Ctrl+Y redo it. In a field the browser's own
 * undo of the text wins, and behind a dialog the plan is not the user's business.
 */
export function useUndoShortcuts(store: PlanStore) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || keysElsewhere(e.target)) return;
            const key = e.key.toLowerCase();
            const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey && !e.metaKey);
            const undo = key === "z" && !e.shiftKey;
            if (!undo && !redo) return;
            e.preventDefault();
            if (undo) store.getState().undo();
            else store.getState().redo();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [store]);
}

/** True where Delete may remove a card: on the canvas (its pane or a card) or on the page itself, not on a tab, a list row or a button elsewhere. */
function onCanvasOrPage(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return true;
    return target === document.body || target === document.documentElement || target.closest(".react-flow") !== null;
}

/**
 * Delete and Backspace remove the selected cards, or the picked link. Only when the focus is on the canvas or nowhere in particular (the
 * page itself), so a key meant for a dock tab, a list row or an inspector button never removes a card. Not while typing
 * (fields, menus), in the areas that opt out of keys (`.nokey`, as React Flow's own delete key did) and not behind a
 * dialog, where the keys belong to the dialog.
 */
export function useDeleteShortcut(store: PlanStore) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.key !== "Delete" && e.key !== "Backspace") || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
            if (keysElsewhere(e.target) || (e.target instanceof HTMLElement && e.target.closest(".nokey")) || !onCanvasOrPage(e.target)) return;
            const { selection, link } = store.getState();
            // A link and cards are never selected together.
            if (link !== null) store.getState().removeLink();
            else if (selection.length > 0) store.getState().removeNodes(selection);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [store]);
}
