import { BaseEdge, useNodesStore, type Edge, type EdgeProps, type NodesStore } from "@xyflow/react";
import { useMemo } from "react";
import { routeLink, type Rect } from "./linkRoute";

/** A link edge; `lane` keeps links that need a lane above the cards apart, `labelShift` the labels of links into one card. */
export type LinkEdgeType = Edge<{ lane: number; labelShift: number }, "link">;

/**
 * The boxes of every card but the two ends of the link, as one text of numbers: the store hands the selector's answer back
 * unchanged only for a value that compares equal, and the link only redraws when a card moved or was resized.
 */
const boxesBut = (source: string, target: string) => (s: NodesStore) =>
    [...s.nodeLookup.values()]
        .flatMap((n) => {
            const { x, y } = n.internals.positionAbsolute;
            return n.id === source || n.id === target || !n.measured.width || !n.measured.height ? [] : [x, y, x + n.measured.width, y + n.measured.height];
        })
        .join(",");

/** A link: orthogonal, with a lane above the cards when the straight way would run behind one (see routeLink). */
export function LinkEdge({ source, target, sourceX, sourceY, targetX, targetY, markerEnd, label, interactionWidth, data }: EdgeProps<LinkEdgeType>) {
    const boxes = useNodesStore(boxesBut(source, target));
    const obstacles = useMemo(() => {
        const flat = boxes === "" ? [] : boxes.split(",").map(Number);
        const rects: Rect[] = [];
        for (let i = 0; i + 3 < flat.length; i += 4)
            rects.push({ left: flat[i] ?? 0, top: flat[i + 1] ?? 0, right: flat[i + 2] ?? 0, bottom: flat[i + 3] ?? 0 });
        return rects;
    }, [boxes]);
    const { path, labelX, labelY } = routeLink({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, obstacles, data?.lane ?? 0, data?.labelShift ?? 0);
    return <BaseEdge path={path} labelX={labelX} labelY={labelY} label={label} markerEnd={markerEnd} interactionWidth={interactionWidth} />;
}
