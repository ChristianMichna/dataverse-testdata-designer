/**
 * React Flow redraws a card only when the object of its node is replaced. While a card is dragged the canvas
 * builds its node list for every pointer move, so every card whose node did not change must keep the same object.
 */

type Inputs = readonly unknown[];

interface Entry<T> {
    id: string;
    /** Everything the object is made from; the old object is kept while each of these is the same value as before. */
    inputs: Inputs;
    make: () => T;
}

const sameInputs = (a: Inputs, b: Inputs) => a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/** Remembers one object per id from call to call; objects of ids that are not listed any more are forgotten. */
export function createStableNodes<T>() {
    let kept = new Map<string, { inputs: Inputs; node: T }>();
    return (entries: ReadonlyArray<Entry<T>>): T[] => {
        const next = new Map<string, { inputs: Inputs; node: T }>();
        const nodes = entries.map(({ id, inputs, make }) => {
            const old = kept.get(id);
            const node = old && sameInputs(old.inputs, inputs) ? old.node : make();
            next.set(id, { inputs, node });
            return node;
        });
        kept = next;
        return nodes;
    };
}

interface Measured {
    measured?: { width?: number; height?: number };
    dragging?: boolean;
    position?: { x: number; y: number };
}

/** Whether two per-card entries say the same, so the earlier object can stay. */
export function sameCardState(a: Measured | undefined, b: Measured): boolean {
    return (
        a !== undefined &&
        a.dragging === b.dragging &&
        a.position?.x === b.position?.x &&
        a.position?.y === b.position?.y &&
        a.measured?.width === b.measured?.width &&
        a.measured?.height === b.measured?.height
    );
}
