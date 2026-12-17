import { act } from "@testing-library/react";

/** The sizes the stub reports, by a class of the observed element. */
type Sizes = Record<string, { width: number; height: number }>;

/**
 * jsdom has no layout, so nothing ever has a size. This stands in for the browser's ResizeObserver: elements with a
 * class named in `sizes` are reported with that size (and again when `resize` changes it); everything else is reported
 * like the default stub of `uiSetup.ts` does (no size), which React Flow is content with.
 * It replaces the real signal at the edge of the browser, so the tool's own code (the hook that reads it, the rules,
 * the components) all run for real. Call `restoreViewport` after every test.
 */
let restore: (() => void) | null = null;

/** Puts the default ResizeObserver stub back. */
export function restoreViewport() {
    restore?.();
    restore = null;
}

export function installViewport(initial: Sizes) {
    restoreViewport();
    const original = globalThis.ResizeObserver;
    const sizes: Sizes = { ...initial };
    const observers = new Set<{ target: Element; notify: () => void }>();
    const sizeOf = (target: Element) => {
        const name = Object.keys(sizes).find((n) => target.classList.contains(n));
        return name ? sizes[name] : undefined;
    };
    class Stub {
        private mine: Array<{ target: Element; notify: () => void }> = [];
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element) {
            const notify = () => {
                const size = sizeOf(target);
                const entry = size ? { target, contentRect: { width: size.width, height: size.height } } : { target };
                this.callback([entry as unknown as ResizeObserverEntry], this);
            };
            const record = { target, notify };
            this.mine.push(record);
            observers.add(record);
            notify();
        }
        unobserve() {}
        disconnect() {
            for (const record of this.mine) observers.delete(record);
            this.mine = [];
        }
    }
    globalThis.ResizeObserver = Stub;
    restore = () => {
        globalThis.ResizeObserver = original;
    };
    return {
        /** The window or an area got another size. */
        resize(name: string, size: { width: number; height: number }) {
            sizes[name] = size;
            act(() => {
                for (const record of observers) if (record.target.classList.contains(name)) record.notify();
            });
        },
    };
}
