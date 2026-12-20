import { useLayoutEffect, type RefObject } from "react";

/**
 * The plan bar sits in the header band between the brand and the right group of pills, whose widths depend on their
 * text (the environment's name, the language). This measures both and writes their widths to `--brand-reserve` and
 * `--end-reserve` on the app element, which the CSS of `.main-head` uses. Without layout (a test) nothing is written
 * and both are 0.
 */
export function useHeaderReserve(app: RefObject<HTMLElement | null>) {
    useLayoutEffect(() => {
        const root = app.current;
        if (!root) return;
        const brand = root.querySelector<HTMLElement>(".brand");
        const end = root.querySelector<HTMLElement>(".topbar-end");
        if (!brand || !end || typeof ResizeObserver === "undefined") return;
        const write = () => {
            root.style.setProperty("--brand-reserve", `${Math.round(brand.getBoundingClientRect().width)}px`);
            root.style.setProperty("--end-reserve", `${Math.round(end.getBoundingClientRect().width)}px`);
        };
        write();
        const observer = new ResizeObserver(write);
        observer.observe(brand);
        observer.observe(end);
        return () => observer.disconnect();
    }, [app]);
}
