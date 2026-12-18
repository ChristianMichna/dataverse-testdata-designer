/**
 * The search of the command palette: which entries match what was typed, best first. A text matches when it
 * contains every word typed (letters and accents do not matter); a match at the start of a word is better than one
 * in the middle of it. Entries with the same score keep the order they came in, so the caller decides what leads.
 */

/** Lower-case, without accents: "Übersicht" matches "ubersicht", German sharp s counts as "ss". */
export function normalize(text: string): string {
    return text.toLowerCase().replaceAll("ß", "ss").normalize("NFD").replace(/\p{M}/gu, "");
}

/** 0 for a match at the start of a word, 1 for one in the middle, null when `word` is not in `text` at all. */
function wordScore(text: string, word: string): number | null {
    let score: number | null = null;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
        if (at === 0 || /[^a-z0-9]/.test(text.charAt(at - 1))) return 0;
        score = 1;
    }
    return score;
}

/** How well the texts match the query: lower is better, null for no match; an empty query matches everything alike. */
export function matchScore(query: string, ...texts: readonly string[]): number | null {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return 0;
    const haystacks = texts.map(normalize);
    let total = 0;
    for (const word of words) {
        const best = haystacks.map((t) => wordScore(t, word)).reduce<number | null>((a, b) => (a === null ? b : b === null ? a : Math.min(a, b)), null);
        if (best === null) return null;
        total += best;
    }
    return total;
}

/** The items that match, best first; each item says which texts are searched. */
export function rankMatches<T>(items: readonly T[], query: string, textsOf: (item: T) => readonly string[]): T[] {
    return items
        .map((item, index) => ({ item, index, score: matchScore(query, ...textsOf(item)) }))
        .flatMap((entry) => (entry.score === null ? [] : [{ ...entry, score: entry.score }]))
        .sort((a, b) => a.score - b.score || a.index - b.index)
        .map((entry) => entry.item);
}
