/**
 * The route of a link on the canvas: orthogonal like React Flow's step edge, but a link that would run behind a card
 * takes a lane above the cards instead. Pure geometry in flow coordinates, no React.
 */

export interface Rect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface Point {
    x: number;
    y: number;
}

/** How far a link leaves its port before it turns, towards the gap between the columns. */
const STUB = 24;
/** Space between a lane and the cards it passes, and between two lanes. */
const LANE_CLEARANCE = 20;
const LANE_STEP = 10;
/** A link counts as touching a card that is nearer than this. */
const TOUCH = 4;

export interface LinkRoute {
    path: string;
    /** Where the label sits: in the middle of the link's longest straight part that is free of cards. */
    labelX: number;
    labelY: number;
}

const pathOf = (points: readonly Point[]) => points.map((p, i) => `${i === 0 ? "M" : "L"}${String(p.x)} ${String(p.y)}`).join(" ");

/** Whether the segment from a to b (horizontal or vertical) touches the rectangle. */
function hits(a: Point, b: Point, rect: Rect): boolean {
    const left = Math.min(a.x, b.x) - TOUCH;
    const right = Math.max(a.x, b.x) + TOUCH;
    const top = Math.min(a.y, b.y) - TOUCH;
    const bottom = Math.max(a.y, b.y) + TOUCH;
    return left < rect.right && rect.left < right && top < rect.bottom && rect.top < bottom;
}

/**
 * From the port on the left edge of the card that holds the lookup (`source`) to the port on the right edge of the card it
 * points to (`target`). `obstacles` are all other cards. The straight way (out of the port, one turn in the middle between
 * the two, into the port) is used when it is free; a link that would cross a card goes up to a lane above the cards in the
 * way, along it, and down again beside the target. `lane` (0, 1, 2 …) keeps several such links apart, `labelShift` moves the
 * label of a straight link along its vertical piece, so the labels of links into the same card do not sit on each other.
 */
export function routeLink(source: Point, target: Point, obstacles: readonly Rect[], lane = 0, labelShift = 0): LinkRoute {
    const middle = (source.x + target.x) / 2;
    const direct = [source, { x: middle, y: source.y }, { x: middle, y: target.y }, target];
    const free = (points: readonly Point[]) => points.every((p, i) => i === 0 || !obstacles.some((o) => hits(points[i - 1] as Point, p, o)));
    // A link that points backwards (the target is right of the source) has no lane: it stays a plain step.
    const forwards = source.x - target.x > 2 * STUB;
    if (!forwards || free(direct)) return { path: pathOf(direct), labelX: middle, labelY: (source.y + target.y) / 2 + labelShift };

    const inReach = obstacles.filter((o) => o.right > target.x && o.left < source.x);
    const laneY = Math.min(source.y, target.y, ...inReach.map((o) => o.top)) - LANE_CLEARANCE - lane * LANE_STEP;
    const out = { x: source.x - STUB, y: source.y };
    const back = { x: target.x + STUB, y: target.y };
    const around = [source, out, { x: out.x, y: laneY }, { x: back.x, y: laneY }, back, target];
    return { path: pathOf(around), labelX: (out.x + back.x) / 2, labelY: laneY };
}
