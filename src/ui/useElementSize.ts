import { useLayoutEffect, useState, type RefObject } from "react";

export interface ElementSize {
    width: number;
    height: number;
}

/**
 * The size of an element in whole pixels, kept up to date with a ResizeObserver; null while it is not known (before the
 * first measurement, or when nothing has a size, as in a test without layout). The size of the element, not of the
 * screen: inside the PPTB host the tool lives in a window or panel of its own, and only that counts.
 */
export function useElementSize(ref: RefObject<HTMLElement | null>): ElementSize | null {
    const [size, setSize] = useState<ElementSize | null>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        // The border box, like the first measurement: an element with padding (the workspace) is as wide as the window, not as its content.
        const update = (rect: { width: number; height: number }) => {
            const next = rect.width > 0 && rect.height > 0 ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null;
            // The same size again keeps the same object, so nothing renders for a sub-pixel change.
            setSize((old) => (old?.width === next?.width && old?.height === next?.height ? old : next));
        };
        // Measured at once, so the first frame is drawn for the real size and does not flash the wide layout.
        update(el.getBoundingClientRect());
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver((entries) => {
            const entry = entries.find((e) => e.target === el);
            const boxes: readonly ResizeObserverSize[] | undefined = entry?.borderBoxSize;
            const box = boxes?.[0];
            // Older engines report no border box (the tests' stand-in only a content rect); the element's own rectangle then says the same.
            update(box ? { width: box.inlineSize, height: box.blockSize } : (entry?.contentRect ?? el.getBoundingClientRect()));
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [ref]);
    return size;
}
