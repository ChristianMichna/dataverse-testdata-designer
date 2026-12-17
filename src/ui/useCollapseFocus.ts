import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * After an area collapsed or opened, keyboard focus that sat in the part that went away would drop to the page.
 * It moves to the button that is left: `whenClosed` after a collapse, `whenOpened` after opening (leave it out to keep focus where it is).
 * Focus that is somewhere valid stays where it is, so a shortcut pressed on the canvas does not pull it away.
 */
export function useCollapseFocus(open: boolean, whenClosed: RefObject<HTMLElement | null>, whenOpened?: RefObject<HTMLElement | null>) {
    const wasOpen = useRef(open);
    useLayoutEffect(() => {
        if (wasOpen.current === open) return;
        wasOpen.current = open;
        const focused = document.activeElement;
        const lost = !focused || focused === document.body || !focused.isConnected || focused.closest("[hidden]");
        if (lost) (open ? whenOpened : whenClosed)?.current?.focus();
    }, [open, whenClosed, whenOpened]);
}
