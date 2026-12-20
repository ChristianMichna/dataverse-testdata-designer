/**
 * The floating layout: the canvas fills the window and the panels float over it, so the part of the canvas that is
 * really free (where cards can be seen) is a rectangle between the panels. These numbers say how much each edge is
 * covered; they must match the CSS in app.css (`--panel-gap`, `--header-band`, the grid of `.workspace`).
 */

/** The gap between panels and to the window edge. */
const PANEL_GAP = 16;
/** The header band: a 16px inset, the 44px pills and a gap of 16px (the top of the workspace). */
const HEADER_BAND = 76;
/** The row of its own for the plan bar in a narrow window, from the workspace top (44px pill and an 8px gap). */
const STACKED_ROW = 52;

/** The height of the collapsed dock: its tab bar and the panel's border (`--dock-bar-height` in app.css). */
export const DOCK_BAR_HEIGHT = 41;
/**
 * The dock never takes more than the workspace's content height minus 200px (the `min()` of the grid in app.css). The
 * workspace is measured with its 16px bottom padding, so that is 200 + the gap off the measured height.
 */
export const DOCK_LEAVES = 200 + PANEL_GAP;

/** What the panels cover on each edge of the canvas, in pixels. */
export interface Insets {
    top: number;
    right: number;
    bottom: number;
    left: number;
}

interface FloatingLayout {
    stacked: boolean;
    /** The grid column of the explorer and of the inspector: the panel's width, or the rail's while it is collapsed or an overlay. */
    explorerColumn: number;
    inspectorColumn: number;
    /** The dock's height (its tab bar only while it is collapsed). */
    dockHeight: number;
    /** Width of an inspector drawer that is open over the right edge of the free canvas, 0 when none. */
    drawerCover: number;
}

/** The covered strips of the canvas. The header band is on top of the canvas in every layout, whether the plan bar shares it or not. */
export function freeInsets(layout: FloatingLayout): Insets {
    return {
        top: HEADER_BAND + (layout.stacked ? STACKED_ROW : 0),
        right: PANEL_GAP + layout.inspectorColumn + PANEL_GAP + layout.drawerCover,
        bottom: PANEL_GAP + layout.dockHeight + PANEL_GAP,
        left: PANEL_GAP + layout.explorerColumn + PANEL_GAP,
    };
}

/** The free rectangle of a canvas whose box is `stage`, in the canvas's own pixels; never smaller than nothing. */
export function freeArea(stage: { width: number; height: number }, insets: Insets): { left: number; top: number; width: number; height: number } {
    return {
        left: insets.left,
        top: insets.top,
        width: Math.max(0, stage.width - insets.left - insets.right),
        height: Math.max(0, stage.height - insets.top - insets.bottom),
    };
}
