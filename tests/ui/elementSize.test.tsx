/**
 * The workspace has padding (the panels float 16px in from the window edge), and the window's width is what the layout
 * rules compare against: the size reported for it must be the border box, not the content box.
 */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useRef } from "react";
import { useElementSize } from "../../src/ui/useElementSize";

const original = globalThis.ResizeObserver;
afterEach(() => {
    globalThis.ResizeObserver = original;
});

function Probe() {
    const ref = useRef<HTMLDivElement>(null);
    const size = useElementSize(ref);
    return <div ref={ref}>{size ? `${size.width}x${size.height}` : "unknown"}</div>;
}

describe("useElementSize", () => {
    it("reports the border box when the browser gives one, not the content box inside the padding", () => {
        class Observer {
            constructor(private readonly callback: ResizeObserverCallback) {}
            observe(target: Element) {
                const entry = { target, contentRect: { width: 1068, height: 700 }, borderBoxSize: [{ inlineSize: 1100, blockSize: 716 }] };
                this.callback([entry as unknown as ResizeObserverEntry], this);
            }
            unobserve() {}
            disconnect() {}
        }
        globalThis.ResizeObserver = Observer;
        render(<Probe />);
        expect(screen.getByText("1100x716")).toBeTruthy();
    });

    it("falls back to the content rect when a browser reports no border box", () => {
        class Observer {
            constructor(private readonly callback: ResizeObserverCallback) {}
            observe(target: Element) {
                this.callback([{ target, contentRect: { width: 900, height: 600 } } as unknown as ResizeObserverEntry], this);
            }
            unobserve() {}
            disconnect() {}
        }
        globalThis.ResizeObserver = Observer;
        render(<Probe />);
        expect(screen.getByText("900x600")).toBeTruthy();
    });
});
