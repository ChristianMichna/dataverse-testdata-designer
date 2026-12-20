import { useReactFlow } from "@xyflow/react";
import { useEffect, useRef, type RefObject } from "react";
import { freeArea, type Insets } from "../../app/floatingLayout";
import { motionDuration } from "../motion";
import { revealShift } from "./revealShift";

/**
 * The canvas runs under the panels, so the selected card is kept in the free rectangle between them: selecting a card, or
 * opening a drawer over the canvas (`trigger` changes), pans the view just far enough (zoom kept, no pan when the card is
 * clear already). Resizing or collapsing a panel does not pan, and closing a drawer does not pan back. `insets` are read
 * when the effect runs, not watched. Must be used inside the React Flow provider.
 */
export function useRevealInFreeArea(stage: RefObject<HTMLElement | null>, selected: string | null, insets: Insets, trigger: boolean) {
    const { setViewport, getViewport, getInternalNode } = useReactFlow();
    const latest = useRef(insets);
    useEffect(() => {
        latest.current = insets;
    }, [insets]);
    useEffect(() => {
        if (selected === null) return;
        const box = stage.current?.getBoundingClientRect();
        const node = getInternalNode(selected);
        if (!box || !node) return;
        const area = freeArea(box, latest.current);
        if (area.width <= 0 || area.height <= 0) return;
        const { x, y, zoom } = getViewport();
        const { dx, dy } = revealShift(
            [{ x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y, width: node.measured.width, height: node.measured.height }],
            { x, y, zoom },
            area,
        );
        if (dx !== 0 || dy !== 0) void setViewport({ x: x + dx, y: y + dy, zoom }, { duration: motionDuration(200) });
    }, [stage, selected, trigger, setViewport, getViewport, getInternalNode]);
}
