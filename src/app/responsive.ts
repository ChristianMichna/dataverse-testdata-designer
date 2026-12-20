/**
 * How the window adapts to its size. Pure functions, so the rules can be tested without a layout engine: the UI
 * measures the window (and a few of its areas) and asks here what to show. Nothing in here is remembered: a narrow
 * window is a derived state, so the layout the user saved for a wide window is never overwritten by it.
 */

import { EXPLORER_WIDTH, INSPECTOR_WIDTH } from "./layoutStore";

/** Below this window width the inspector is a rail and its content opens as a drawer over the canvas. */
const INSPECTOR_DRAWER_BELOW = 1100;
/** Below this window width the table explorer is a rail too, and opens as a flyout over the canvas. */
const EXPLORER_FLYOUT_BELOW = 900;
/** Below this window width the plan bar cannot sit in the header band between the brand and the right group: it gets a row of its own. */
const HEADER_STACKED_BELOW = 1100;
/** Below this width of the plan bar the numbers become icons and import and export move into the File menu. */
const PLAN_BAR_COMPACT_BELOW = 1040;
/** Below this width of the plan bar the Save button is an icon and the plan numbers live in the File menu only. */
const PLAN_BAR_MINIMAL_BELOW = 640;
/** Window width from which the explorer and the inspector keep their full default width. */
const FULL_SIZE_FROM = 1280;

type ExplorerMode = "docked" | "flyout";
type InspectorMode = "docked" | "drawer";
export type PlanBarTier = "full" | "compact" | "minimal";

export interface AreaModes {
    explorer: ExplorerMode;
    inspector: InspectorMode;
}

/** A width that is not known yet (no layout was measured) counts as roomy: nothing collapses on a guess. */
export function areaModes(windowWidth: number | null): AreaModes {
    if (windowWidth === null) return { explorer: "docked", inspector: "docked" };
    return {
        explorer: windowWidth < EXPLORER_FLYOUT_BELOW ? "flyout" : "docked",
        inspector: windowWidth < INSPECTOR_DRAWER_BELOW ? "drawer" : "docked",
    };
}

/** Whether the plan bar has a row of its own under the header pills (true in a window under 1100px wide). */
export function headerStacked(windowWidth: number | null): boolean {
    return windowWidth !== null && windowWidth < HEADER_STACKED_BELOW;
}

export function planBarTier(planBarWidth: number | null): PlanBarTier {
    if (planBarWidth === null || planBarWidth >= PLAN_BAR_COMPACT_BELOW) return "full";
    return planBarWidth >= PLAN_BAR_MINIMAL_BELOW ? "compact" : "minimal";
}

/** The width of a side area to draw. */
interface WidthDefaults {
    /** The size of an area the user never changed. */
    initial: number;
    /** What it shrinks to in a window narrower than `FULL_SIZE_FROM`. */
    narrow: number;
}

// The initial sizes are the layout store's: one place says what "the default" is.
export const EXPLORER_DEFAULTS: WidthDefaults = { initial: EXPLORER_WIDTH.initial, narrow: 208 };
export const INSPECTOR_DEFAULTS: WidthDefaults = { initial: INSPECTOR_WIDTH.initial, narrow: 280 };

/**
 * The width to draw: what the user chose, but the default (also what "restore the default size" returns to) is a bit
 * narrower while the window is under 1280 px, so the canvas keeps its room. A size the user set is never touched.
 * The default is told apart by its value alone, so a size the user drags to exactly the default value counts as the
 * default too and is drawn at the narrow default in a window under 1280 px (a difference of a few pixels).
 */
export function sideWidth(stored: number, windowWidth: number | null, defaults: WidthDefaults): number {
    return stored === defaults.initial && windowWidth !== null && windowWidth < FULL_SIZE_FROM ? defaults.narrow : stored;
}

/** Heights of the dock the user never changed, by the height of the workspace (below the header). */
const DOCK_DEFAULT_STEPS: ReadonlyArray<{ from: number; height: number }> = [
    { from: 680, height: 300 },
    { from: 600, height: 200 },
    { from: 0, height: 132 },
];

/** Like `sideWidth` for the bottom area: the default height is lower in a window that is not tall. */
export function dockHeightFor(stored: number, initial: number, workspaceHeight: number | null): number {
    if (stored !== initial || workspaceHeight === null) return stored;
    return DOCK_DEFAULT_STEPS.find((step) => workspaceHeight >= step.from)?.height ?? stored;
}

/**
 * Which of the dock's tabs to draw in the tab row, the rest go into the overflow menu. `widths` are the natural
 * widths of all tabs in order, `available` the room of the row and `more` the width of the overflow button. The
 * selected tab is always among the visible ones; the others are taken in order for as long as they fit.
 * Returns the indices of the visible tabs in ascending order; when everything fits there is no overflow button,
 * so it needs no room.
 */
export function fitTabs(widths: readonly number[], available: number, more: number, selected: number): number[] {
    const all = widths.map((_, i) => i);
    if (widths.reduce((sum, w) => sum + w, 0) <= available) return all;
    const visible = new Set<number>();
    let room = available - more;
    const take = (index: number) => {
        visible.add(index);
        room -= widths[index] ?? 0;
    };
    if (widths[selected] !== undefined) take(selected);
    for (const index of all) {
        if (visible.has(index)) continue;
        const width = widths[index] ?? 0;
        if (width > room) break;
        take(index);
    }
    return all.filter((i) => visible.has(i));
}
