import { useReactFlow } from "@xyflow/react";
import { useEffect, useRef, type RefObject } from "react";
import { motionDuration } from "../motion";
import { revealShift } from "./revealShift";

/**
 * Keeps the view where the user put it, except for two moments. The whole plan is shown when it is loaded, imported
 * (a new `revision`) or gets its first card. After that a new card is only panned into view with the zoom kept, so the
 * canvas never jumps under the cursor. Must be used inside the React Flow provider.
 */
export function useViewFollowsPlan(stage: RefObject<HTMLElement | null>, nodes: ReadonlyArray<{ id: string }>, revision: number) {
    const { fitView, setViewport, getViewport, getInternalNode } = useReactFlow();
    const known = useRef<{ ids: ReadonlySet<string>; revision: number } | null>(null);
    useEffect(() => {
        const ids = new Set(nodes.map((n) => n.id));
        const before = known.current;
        known.current = { ids, revision };
        if (ids.size === 0) return;
        if (!before || before.revision !== revision || before.ids.size === 0) {
            void fitView({ maxZoom: 1, duration: motionDuration(200) });
            return;
        }
        const added = [...ids].filter((id) => !before.ids.has(id));
        if (added.length === 0) return;
        const area = stage.current?.getBoundingClientRect();
        if (!area) return;
        const { x, y, zoom } = getViewport();
        // The smallest shift that brings all of the new cards into view with some margin.
        const cards = added.flatMap((id) => {
            const node = getInternalNode(id);
            return node
                ? [{ x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y, width: node.measured.width, height: node.measured.height }]
                : [];
        });
        const { dx, dy } = revealShift(cards, { x, y, zoom }, area);
        if (dx !== 0 || dy !== 0) void setViewport({ x: x + dx, y: y + dy, zoom }, { duration: motionDuration(200) });
    }, [stage, nodes, revision, fitView, setViewport, getViewport, getInternalNode]);
}
