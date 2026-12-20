/** How many tag colour pairs the themes define (`--tag-1` … `--tag-6`). */
const TAG_COUNT = 6;

/** A stable 1-based colour number for a table, so it keeps its colour in every plan and in the explorer. */
export function tagNumber(logicalName: string): number {
    let hash = 0;
    for (const char of logicalName) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
    return (hash % TAG_COUNT) + 1;
}

/** The small coloured square with the first letter of a table. Decorative: the table's name is always beside it. */
export function TableTag({ logicalName }: { logicalName: string }) {
    return (
        // The letter is drawn by CSS (attr()), so it never becomes part of a row's or a card's text.
        <span className={`table-tag tag-${tagNumber(logicalName)}`} data-letter={logicalName.charAt(0).toUpperCase()} aria-hidden="true" />
    );
}
