import { act } from "@testing-library/react";

/**
 * jsdom has no layout, so React Flow draws a link only once it has measured the ports of both cards, and it measures
 * them again whenever the browser reports a new size. This stands in for that report: install it before rendering, call
 * `remeasure` after the plan has changed, and the links are drawn as in a browser. Call `restore` after the test.
 */
export function installRemeasure() {
    const original = globalThis.ResizeObserver;
    const watched: Array<{ target: Element; callback: ResizeObserverCallback; observer: ResizeObserver }> = [];
    class Recorder {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element) {
            watched.push({ target, callback: this.callback, observer: this });
            this.callback([{ target } as ResizeObserverEntry], this);
        }
        unobserve() {}
        disconnect() {}
    }
    globalThis.ResizeObserver = Recorder;
    return {
        remeasure: () => {
            act(() => {
                for (const { target, callback, observer } of watched)
                    if (target.isConnected && target.classList.contains("react-flow__node")) callback([{ target } as ResizeObserverEntry], observer);
            });
        },
        restore: () => {
            globalThis.ResizeObserver = original;
        },
    };
}
