import { useCallback, useLayoutEffect, useState } from "react";

/** Rows drawn beyond the visible ones on each side, so fast scrolling and Tab never meet an empty edge. */
const OVERSCAN = 8;
/** Used while the scroll container has no height yet (before layout, and in tests without layout). */
const FALLBACK_VIEWPORT = 600;

export interface WindowedRows {
    /** Pass to the `ref` of the scroll container. */
    attach: (element: HTMLElement | null) => void;
    /** The rows to draw: `start` up to, not including, `end`. */
    start: number;
    end: number;
    /** Height of the rows left out before and after the drawn ones; render it as a spacer so the scrollbar stays true. */
    before: number;
    after: number;
}

function jumpToTop(el: HTMLElement) {
    el.scrollTop = 0;
    // A browser reports the jump with a scroll event a moment later. Reporting it right away moves the window in the
    // same frame (no frame with the new list at the old position) and keeps environments without layout in step.
    el.dispatchEvent(new Event("scroll"));
}

/**
 * Draws only the rows of a long list that are near the viewport. The list container scrolls; every row has
 * the same height, so the position of any row is known without measuring it. The state holds the first
 * visible row, not the scroll offset, so scrolling re-renders once per row and not once per pixel.
 *
 * `resetKey` scrolls back to the top when it changes, as a new search result starts at its first row.
 * Limits of windowing: a focused row the mouse wheel scrolls far out of the window loses focus, and Shift+Tab
 * from below lands on the last drawn row, not on the last row of the list.
 */
export function useWindowedRows(count: number, rowHeight: number, resetKey: unknown): WindowedRows {
    const [container, setContainer] = useState<HTMLElement | null>(null);
    const [view, setView] = useState({ firstRow: 0, viewport: FALLBACK_VIEWPORT });

    // Subscribes while the container is mounted. The callback ref returns its cleanup (React 19), so it is the one
    // place that knows when to subscribe and when to let go.
    const attach = useCallback(
        (el: HTMLElement | null) => {
            setContainer(el);
            if (!el) return;
            const measure = () => {
                const firstRow = Math.floor(Math.max(0, el.scrollTop) / rowHeight);
                const viewport = el.clientHeight || FALLBACK_VIEWPORT;
                setView((old) => (old.firstRow === firstRow && old.viewport === viewport ? old : { firstRow, viewport }));
            };
            measure();
            el.addEventListener("scroll", measure, { passive: true });
            const observer = new ResizeObserver(measure);
            observer.observe(el);
            return () => {
                el.removeEventListener("scroll", measure);
                observer.disconnect();
            };
        },
        [rowHeight],
    );

    useLayoutEffect(() => {
        if (container) jumpToTop(container);
    }, [container, resetKey]);

    const visible = Math.ceil(view.viewport / rowHeight);
    const start = Math.min(Math.max(0, view.firstRow - OVERSCAN), Math.max(0, count - visible - 2 * OVERSCAN));
    const end = Math.min(count, Math.max(start, view.firstRow + visible + OVERSCAN));
    return { attach, start, end, before: start * rowHeight, after: (count - end) * rowHeight };
}
