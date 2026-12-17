/** The cards that stay selected keep their order, newly selected ones follow; the last one is the card the columns tab shows. */
export const orderedSelection = (previous: readonly string[], picked: readonly string[]): string[] => [
    ...previous.filter((id) => picked.includes(id)),
    ...picked.filter((id) => !previous.includes(id)),
];
