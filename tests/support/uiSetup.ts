import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
    cleanup();
});

// jsdom has no layout. React Flow measures nodes before it shows them, so give it the minimum it needs
// (the setup React Flow documents for testing in jsdom).
class ResizeObserverStub {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
        this.callback([{ target } as ResizeObserverEntry], this);
    }
    unobserve() {}
    disconnect() {}
}

class DOMMatrixReadOnlyStub {
    m22: number;
    constructor(transform?: string) {
        const scale = /scale\(([\d.]+)\)/.exec(transform ?? "")?.[1];
        this.m22 = scale === undefined ? 1 : Number(scale);
    }
}

globalThis.ResizeObserver = ResizeObserverStub;
globalThis.DOMMatrixReadOnly = DOMMatrixReadOnlyStub as unknown as typeof DOMMatrixReadOnly;
Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: {
        get(this: HTMLElement) {
            return Number.parseFloat(this.style.height) || 1;
        },
    },
    offsetWidth: {
        get(this: HTMLElement) {
            return Number.parseFloat(this.style.width) || 1;
        },
    },
});
(SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;

// jsdom has <dialog> but neither showModal nor close (jsdom issue #3294); the browser provides both.
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, returnValue?: string) {
    if (returnValue !== undefined) this.returnValue = returnValue;
    this.open = false;
    this.dispatchEvent(new Event("close"));
};

// jsdom has no layout, so it does not scroll anything into view; the dropdown asks for it for the active option.
Element.prototype.scrollIntoView = () => undefined;
