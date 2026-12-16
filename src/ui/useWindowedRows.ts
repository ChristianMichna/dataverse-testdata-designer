import { useCallback, useEffect, useState } from "react";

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
    // Browsers announce the jump themselves; announcing it here too keeps environments without layout in step.
    el.dispatchEvent(new Event("scroll"));
}

/**
 * Draws only the rows of a long list that are near the viewport. The list container scrolls; every row has
 * the same height, so the position of any row is known without measuring it. The state holds the first
 * visible row, not the scroll offset, so scrolling re-renders once per row and not once per pixel.
 *
 * `resetKey` scrolls back to the top when it changes, as a new search result starts at its first row.
 */
export function useWindowedRows(count: number, rowHeight: number, resetKey: unknown): WindowedRows {
    const [container, setContainer] = useState<HTMLElement | null>(null);
    const [view, setView] = useState({ firstRow: 0, viewport: FALLBACK_VIEWPORT });

    // Subscribes while the container is mounted; the callback ref is the one place that knows when that is.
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

    useEffect(() => {
        if (container) jumpToTop(container);
    }, [container, resetKey]);

    const visible = Math.ceil(view.viewport / rowHeight);
    const start = Math.min(Math.max(0, view.firstRow - OVERSCAN), Math.max(0, count - visible - 2 * OVERSCAN));
    const end = Math.min(count, Math.max(start, view.firstRow + visible + OVERSCAN));
    return { attach, start, end, before: start * rowHeight, after: (count - end) * rowHeight };
}
