/** What the command palette finds: every word typed, in any of the texts, whatever the case or accents. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchScore, normalize, rankMatches } from "../../src/app/paletteSearch";

describe("palette search", () => {
    it("finds a text that contains every word typed, in any order, and no other", () => {
        expect(matchScore("order add", "Add Order")).not.toBeNull();
        expect(matchScore("order add", "Add Account")).toBeNull();
        expect(matchScore("ord", "Auftrag", "salesorder")).not.toBeNull();
    });

    it("does not care about case, accents or the German sharp s", () => {
        expect(matchScore("FUSSNOTE", "Fußnote")).not.toBeNull();
        expect(matchScore("ubersicht", "Übersicht")).not.toBeNull();
        expect(matchScore("Übersicht", "ubersicht")).not.toBeNull();
    });

    it("ranks the start of a word above the middle of one, and keeps the order of equal matches", () => {
        const items = ["Cust-order", "Order", "Sales order", "Border", "Anfrage"];
        expect(rankMatches(items, "ord", (t) => [t])).toEqual(["Cust-order", "Order", "Sales order", "Border"]);
        // A word start later in the text counts, even when the word also appears in the middle of an earlier one.
        expect(rankMatches(["Border", "Border order"], "order", (t) => [t])).toEqual(["Border order", "Border"]);
        expect(rankMatches(["b1", "a1", "c1"], "1", (t) => [t])).toEqual(["b1", "a1", "c1"]);
    });

    it("matches everything when nothing is typed", () => {
        fc.assert(
            fc.property(fc.array(fc.string()), (items) => {
                expect(rankMatches(items, "  ", (t) => [t])).toEqual(items);
            }),
        );
    });

    it("never finds an item that does not contain the typed text", () => {
        fc.assert(
            fc.property(fc.string({ minLength: 1 }), fc.string(), (word, other) => {
                fc.pre(normalize(other).indexOf(normalize(word).trim()) < 0 && normalize(word).trim() !== "" && !/\s/.test(normalize(word).trim()));
                expect(matchScore(word, other)).toBeNull();
            }),
        );
    });
});
