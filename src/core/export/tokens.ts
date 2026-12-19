/**
 * Values in the script that are known only when the code runs sit inside strings as tokens, which the language files turn
 * into expressions: the run prefix, the id of the record being worked on, the name of that record, and the id of a record
 * created earlier. A character no value contains marks them.
 */
const MARK = "\u0001";

export const token = {
    prefix: `${MARK}prefix${MARK}`,
    id: `${MARK}id${MARK}`,
    /** The value of `column` of the record being worked on; `capped` cuts it to what a close activity's subject holds. */
    subject: (column: string, capped: boolean) => `${MARK}subject:${column}:${capped ? "capped" : "whole"}${MARK}`,
    /** The record with the 0-based `index` of the card called `variable`. */
    ref: (variable: string, index: number) => `${MARK}ref:${variable}:${String(index)}${MARK}`,
};

export type Part =
    | { kind: "text"; text: string }
    | { kind: "prefix" }
    | { kind: "id" }
    | { kind: "subject"; column: string; capped: boolean }
    | { kind: "ref"; variable: string; index: number };

/** A string cut into its text and its tokens. */
export function partsOf(text: string): Part[] {
    return text.split(MARK).flatMap((piece, i): Part[] => {
        if (i % 2 === 0) return piece === "" ? [] : [{ kind: "text", text: piece }];
        const [kind, a = "", b = ""] = piece.split(":");
        if (kind === "prefix" || kind === "id") return [{ kind }];
        if (kind === "subject") return [{ kind, column: a, capped: b === "capped" }];
        return [{ kind: "ref", variable: a, index: Number(b) }];
    });
}
