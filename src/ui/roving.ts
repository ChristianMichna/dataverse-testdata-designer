/**
 * The keys of a widget with one tab stop (ARIA tabs, a list of rows): the arrows of its direction move to the previous
 * or next entry, Home and End to the first and last. Returns the index to move to, or null when the key is not one of
 * them. With `wrap` the arrows continue at the other end (tabs do), without they stop there (a long list does).
 */
export function rovingTarget(key: string, current: number, count: number, direction: "horizontal" | "vertical", wrap: boolean): number | null {
    if (count <= 0) return null;
    const [previous, next] = direction === "horizontal" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (key === "Home") return 0;
    if (key === "End") return count - 1;
    if (key !== previous && key !== next) return null;
    const to = current + (key === next ? 1 : -1);
    return wrap ? (to + count) % count : Math.min(count - 1, Math.max(0, to));
}
