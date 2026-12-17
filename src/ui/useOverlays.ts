import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import type { OverlayArea, createLayoutStore } from "../app/layoutStore";
import { dialogOpen } from "./dialogOpen";
import { focusArea, registerArea } from "./focusAreas";

/**
 * The flyout (explorer) and drawer (inspector) of a narrow window: opening and closing them, what Escape and a keyboard move
 * out of them do, and how F6 reaches them. `flyout` and `drawer` say which area is an overlay right now (derived from the
 * window's size, see `areaModes`); `overlay` is the one that is open.
 */
export function useOverlays(layout: ReturnType<typeof createLayoutStore>, overlay: OverlayArea | null, flyout: boolean, drawer: boolean) {
    /** Where the focus was when an overlay opened, so Escape can give it back. */
    const opener = useRef<HTMLElement | null>(null);
    const showOverlay = useCallback(
        (area: OverlayArea, moveFocus: boolean) => {
            if (layout.getState().overlay === area) return;
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            // Drawn at once, so the focus has something to land on.
            flushSync(() => layout.getState().openOverlay(area));
            if (moveFocus) focusArea(area);
        },
        [layout],
    );
    /** Closes the overlay; focus that is inside it goes back to where it came from (else to the rail's button). */
    const hideOverlay = useCallback(() => {
        const area = layout.getState().overlay;
        if (!area) return;
        const root = document.querySelector<HTMLElement>(`[data-overlay="${area}"]`);
        if (root?.contains(document.activeElement)) {
            const back = opener.current?.isConnected && !root.contains(opener.current) ? opener.current : null;
            (back ?? document.querySelector<HTMLElement>(`[data-rail="${area}"] button`))?.focus();
        }
        layout.getState().closeOverlay();
    }, [layout]);
    const toggleOverlay = useCallback(
        (area: OverlayArea) => (layout.getState().overlay === area ? hideOverlay() : showOverlay(area, true)),
        [layout, hideOverlay, showOverlay],
    );

    // Back in a window with room, a drawer that was open is simply the docked area again: nothing is left open over the canvas.
    useEffect(() => {
        const open = layout.getState().overlay;
        if ((open === "explorer" && !flyout) || (open === "inspector" && !drawer)) layout.getState().closeOverlay();
    }, [layout, flyout, drawer, overlay]);

    // Escape closes what is open over the canvas. On a card it must be heard before React Flow, which would deselect the card
    // and drop the focus: the first Escape only closes the drawer, a second one then deselects as usual.
    useEffect(() => {
        if (overlay === null) return;
        const closes = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && !dialogOpen();
        const onCard = (event: KeyboardEvent) => {
            if (!closes(event) || !(event.target instanceof Element) || !event.target.closest(".react-flow__node")) return;
            event.stopPropagation();
            hideOverlay();
        };
        const elsewhere = (event: KeyboardEvent) => {
            if (closes(event)) hideOverlay();
        };
        document.addEventListener("keydown", onCard, true);
        document.addEventListener("keydown", elsewhere);
        return () => {
            document.removeEventListener("keydown", onCard, true);
            document.removeEventListener("keydown", elsewhere);
        };
    }, [overlay, hideOverlay]);

    // An overlay must not hide what has the keyboard focus (WCAG 2.2 focus not obscured): when Tab or Shift+Tab moves the focus out
    // of it and out of its rail, it closes. A click is left alone (the user sees what they click, and the card that is clicked
    // with the drawer open opens it for that card), and so are menus and lists drawn outside the overlay and dialogs.
    useEffect(() => {
        if (overlay === null) return;
        let byKeyboard = false;
        // A key pressed inside a dialog belongs to the dialog: when it closes (Escape) the browser puts the focus back on what opened
        // it, which is no keyboard move out of the overlay. A fresh pointerdown resets the flag too. After any other keyboard command a
        // focus move outside the overlay closes it, also a programmatic one (accepted).
        const keyed = () => {
            if (!dialogOpen()) byKeyboard = true;
        };
        const pointed = () => (byKeyboard = false);
        const moved = (event: FocusEvent) => {
            if (!byKeyboard || !(event.target instanceof Element) || dialogOpen()) return;
            if (event.target.closest(`[data-overlay="${overlay}"], [data-rail="${overlay}"], [role="menu"], [role="listbox"]`)) return;
            hideOverlay();
        };
        document.addEventListener("keydown", keyed, true);
        document.addEventListener("pointerdown", pointed, true);
        document.addEventListener("focusin", moved);
        return () => {
            document.removeEventListener("keydown", keyed, true);
            document.removeEventListener("pointerdown", pointed, true);
            document.removeEventListener("focusin", moved);
        };
    }, [overlay, hideOverlay]);

    // F6, Enter on a card and the like reach a rail's area by opening it, and leave it by closing it again.
    useEffect(() => {
        const hooksFor = (area: OverlayArea, overlaid: boolean) =>
            registerArea(area, {
                open: () => overlaid && showOverlay(area, false),
                close: () => layout.getState().overlay === area && layout.getState().closeOverlay(),
            });
        const off = [hooksFor("explorer", flyout), hooksFor("inspector", drawer)];
        return () => off.forEach((remove) => remove());
    }, [layout, flyout, drawer, showOverlay]);

    return { showOverlay, hideOverlay, toggleOverlay };
}
