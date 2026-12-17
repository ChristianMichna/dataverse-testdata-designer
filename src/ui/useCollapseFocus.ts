import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { FocusArea } from "./focusAreas";

/**
 * After an area collapsed or opened, keyboard focus that sat in the part that went away would drop to the page.
 * It moves to the button that is left: `whenClosed` after a collapse, `whenOpened` after opening (leave it out to keep focus where it is).
 * Only focus that really was in the area (its panel or its rail) is moved. Focus that is somewhere valid stays where it is, so a
 * shortcut pressed on the canvas does not pull it away, and so does a page with no focus at all: an area that collapses because
 * the window got narrower (also the first measurement at start-up) must not put a visible focus ring on a rail button.
 */
export function useCollapseFocus(area: FocusArea, open: boolean, whenClosed: RefObject<HTMLElement | null>, whenOpened?: RefObject<HTMLElement | null>) {
    const wasOpen = useRef(open);
    /** The element that had the focus inside the area, as long as the focus is still there. */
    const held = useRef<Element | null>(null);
    useEffect(() => {
        const mine = `[data-area="${area}"], [data-rail="${area}"]`;
        const entered = (event: FocusEvent) => {
            held.current = event.target instanceof Element && event.target.closest(mine) ? event.target : null;
        };
        // Focus that leaves for the page (a click on nothing, the window losing focus) is no longer in the area. An element that is
        // removed while it has the focus sends no event at all, which is the case this hook exists for.
        const left = (event: FocusEvent) => {
            if (event.target === held.current && event.target instanceof Element && event.target.isConnected) held.current = null;
        };
        document.addEventListener("focusin", entered);
        document.addEventListener("focusout", left);
        return () => {
            document.removeEventListener("focusin", entered);
            document.removeEventListener("focusout", left);
        };
    }, [area]);
    useLayoutEffect(() => {
        if (wasOpen.current === open) return;
        wasOpen.current = open;
        const focused = document.activeElement;
        const lost = !focused || focused === document.body || !focused.isConnected || focused.closest("[hidden]");
        const had = held.current;
        held.current = null;
        // The focus call comes after the reset: it sends focusin, which records the button as the area's focus again.
        if (lost && had) (open ? whenOpened : whenClosed)?.current?.focus();
    }, [open, whenClosed, whenOpened]);
}
