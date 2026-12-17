/**
 * The four working areas of the window and where keyboard focus lands when one is asked for (F6, Enter on a card,
 * Restore). Each area marks its root with `data-area`; what to focus inside it is decided here, in one place.
 */
export type FocusArea = "explorer" | "canvas" | "inspector" | "dock";

/** Reading order of the areas; F6 walks through them, Shift+F6 backwards. */
const ORDER: readonly FocusArea[] = ["explorer", "canvas", "inspector", "dock"];

/** What to focus first in an area, most wanted first; the first one that exists and is not disabled wins. */
const TARGETS: Record<FocusArea, readonly string[]> = {
    // The row that is the list's tab stop, else the search box (while the list loads), else the rail button of a collapsed explorer.
    explorer: ['.table-row[tabindex="0"]', 'input[type="search"]', "button"],
    // The selected card, any card, a tool of the canvas, the canvas itself.
    canvas: [".react-flow__node.selected", ".react-flow__node", ".stage-tools button:not(:disabled)"],
    // The first control of the selected card (its count), else the buttons of the head or the rail.
    inspector: [".inspector-body input:not(:disabled)", ".inspector-body button:not(:disabled)", "button"],
    // The selected tab is the tab stop of the tab list.
    dock: ['[role="tab"][tabindex="0"]', "button"],
};

/**
 * What an area can do when focus is asked for or leaves it. In a narrow window the explorer and the inspector live behind
 * a rail and open over the canvas: reaching them opens them, and moving on closes them again.
 */
interface AreaHooks {
    open?: () => void;
    close?: () => void;
}
// Module-level on purpose: the areas are found in the document (`data-area`), which belongs to one window, so only one App
// instance per document is supported. A second one would take the hooks of the first (and remove them again when it unmounts).
const hooks = new Map<FocusArea, AreaHooks>();

/** Registers what to do for an area; the returned function removes it again. */
export function registerArea(area: FocusArea, areaHooks: AreaHooks): () => void {
    hooks.set(area, areaHooks);
    return () => {
        if (hooks.get(area) === areaHooks) hooks.delete(area);
    };
}

function rootOf(area: FocusArea): HTMLElement | null {
    return [...document.querySelectorAll<HTMLElement>(`[data-area="${area}"]`)].find((el) => !el.hidden) ?? null;
}

function targetOf(area: FocusArea): HTMLElement | null {
    const root = rootOf(area);
    if (!root) return null;
    for (const selector of TARGETS[area]) {
        const found = root.querySelector<HTMLElement>(selector);
        if (found) return found;
    }
    // An area without a control (an empty canvas) takes the focus itself.
    return root.tabIndex === -1 ? root : null;
}

/** Moves the keyboard focus into an area; false when it has nothing to focus (for example a hidden one). */
export function focusArea(area: FocusArea): boolean {
    hooks.get(area)?.open?.();
    const target = targetOf(area);
    if (!target) return false;
    target.focus();
    return document.activeElement === target;
}

/** The area the focus is in now, or null (on the page itself, in the plan bar or the header). */
function currentArea(): FocusArea | null {
    const root = document.activeElement?.closest<HTMLElement>("[data-area]");
    const area = root?.dataset.area;
    return ORDER.find((a) => a === area) ?? null;
}

/** F6 and Shift+F6: the next or previous area that can take the focus. */
export function cycleArea(direction: 1 | -1) {
    const current = currentArea();
    const from = current === null ? (direction === 1 ? -1 : ORDER.length) : ORDER.indexOf(current);
    for (let step = 1; step <= ORDER.length; step++) {
        const area = ORDER[(((from + direction * step) % ORDER.length) + ORDER.length) % ORDER.length];
        if (!area || !focusArea(area)) continue;
        // A drawer or flyout the focus just left has done its job.
        if (current !== null && current !== area) hooks.get(current)?.close?.();
        return;
    }
}
