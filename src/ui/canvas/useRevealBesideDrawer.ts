import { useReactFlow } from "@xyflow/react";
import { useEffect, type RefObject } from "react";
import { motionDuration } from "../motion";
import { revealShift } from "./revealShift";

/**
 * While a drawer covers the right edge of the canvas, the selected card is kept in the part that stays free: opening the
 * drawer or selecting another card pans the view just far enough (zoom kept, no pan when the card is clear already).
 * Closing the drawer does not pan back. Must be used inside the React Flow provider.
 */
export function useRevealBesideDrawer(stage: RefObject<HTMLElement | null>, selected: string | null, coveredRight: number) {
    const { setViewport, getViewport, getInternalNode } = useReactFlow();
    useEffect(() => {
        if (coveredRight <= 0 || selected === null) return;
        const area = stage.current?.getBoundingClientRect();
        const node = getInternalNode(selected);
        if (!area || area.width <= coveredRight || !node) return;
        const { x, y, zoom } = getViewport();
        const { dx, dy } = revealShift(
            [{ x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y, width: node.measured.width, height: node.measured.height }],
            { x, y, zoom },
            { width: area.width - coveredRight, height: area.height },
        );
        if (dx !== 0 || dy !== 0) void setViewport({ x: x + dx, y: y + dy, zoom }, { duration: motionDuration(200) });
    }, [stage, selected, coveredRight, setViewport, getViewport, getInternalNode]);
}
