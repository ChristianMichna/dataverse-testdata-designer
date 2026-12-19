/**
 * Edge-case values: what a column's metadata allows at its limits, as a list per column. Record 1 gets the
 * first entry, record 2 the second, and so on round; there is no chance in it, so the same plan gives the same
 * records. The limits come from the column (length, range, options), never from a table's name. A column that is
 * not required also gets the empty value in its turn, so "left blank" is tried as well.
 */
import type { ColumnInfo } from "../metadata";
import { editableKind, maxLengthOf } from "../plan";
import type { GeneratedValue } from "./values";

/** Length used when the environment reports none for a text column, and for a memo. */
const UNKNOWN_TEXT_LENGTH = 100;
const UNKNOWN_MEMO_LENGTH = 2000;
/** Whole numbers beyond this lose digits in JSON, so a 64-bit limit is cut here. */
const SAFE = Number.MAX_SAFE_INTEGER;

/** The text cut to `limit` UTF-16 units without cutting a character (an emoji is two units) in half. */
function fit(text: string, limit: number): string | undefined {
    let out = "";
    for (const character of text) {
        if (out.length + character.length > limit) break;
        out += character;
    }
    return out === "" ? undefined : out;
}

/** `pattern` repeated up to exactly `limit` units: the longest value the column holds. */
function filled(pattern: string, limit: number): string | undefined {
    return fit(pattern.repeat(Math.ceil(limit / pattern.length) + 1), limit);
}

function plainTexts(limit: number, multiline: boolean): Array<string | undefined> {
    return [
        filled("Wgäöü ", limit),
        fit("a", limit),
        fit("Ünïcödé Ωmega 日本語 العربية", limit),
        fit("Emoji 😀🚀 test", limit),
        fit(" leading and trailing ", limit),
        fit(`<b>"O'Brien" & Co.</b>; DROP TABLE x; -- %_\\`, limit),
        ...(multiline ? [fit("line 1\nline 2\r\n\ttabbed", limit)] : []),
    ];
}

/** Addresses stay under the reserved .invalid domain even at their limits, so no flow can write to a real person. */
function addressTexts(format: string, limit: number): Array<string | undefined> {
    const suffix = format === "Email" ? "@example.invalid" : format === "Url" ? ".example.invalid" : "";
    if (format === "Phone") return [fit("030 23125 999", limit), fit("+1 555 0100", limit)];
    const head = format === "Url" ? "https://" : "";
    const room = limit - suffix.length - head.length;
    return [room >= 1 ? `${head}${"a".repeat(room)}${suffix}` : undefined, room >= 2 ? `${head}a${suffix}` : undefined];
}

function textCandidates(column: ColumnInfo, room: number): Array<string | undefined> {
    const known = maxLengthOf(column);
    const limit = Math.max(0, (known ?? (column.type === "memo" ? UNKNOWN_MEMO_LENGTH : UNKNOWN_TEXT_LENGTH)) - room);
    if (column.type === "text" && column.format !== null && ["Email", "Phone", "Url"].includes(column.format)) return addressTexts(column.format, limit);
    return plainTexts(limit, column.type === "memo");
}

/** The limits of a number column and the values next to zero, each only when the column's range holds it. */
function numberCandidates(column: ColumnInfo): number[] {
    if (column.type !== "integer" && column.type !== "bigint" && column.type !== "decimal" && column.type !== "double" && column.type !== "money") return [];
    const low = column.min === null ? null : Math.max(column.min, -SAFE);
    const high = column.max === null ? null : Math.min(column.max, SAFE);
    const whole = column.type === "integer" || column.type === "bigint";
    const step = whole ? 1 : 10 ** -(column.precision ?? 2);
    const holds = (n: number) => (low === null || n >= low) && (high === null || n <= high);
    const candidates = [low, high, 0, step, -step, high === null ? null : high - step].filter((n): n is number => n !== null && holds(n));
    return [...new Set(candidates.map((n) => Number(n.toFixed(whole ? 0 : (column.precision ?? 2)))))];
}

function dateCandidates(column: ColumnInfo): string[] {
    const time = column.type === "datetime" && !column.dateOnly;
    const at = (date: string, clock: string) => (time ? `${date}T${clock}` : date);
    // The first day of the 20th century, a leap day and the last day of the 30th century.
    return [at("1900-01-01", "00:00"), at("2024-02-29", "12:00"), at("2999-12-31", "23:59")];
}

/** Whole-number formats whose values come from a fixed list of codes, not from a range. */
const CODE_FORMATS: ReadonlySet<string> = new Set(["TimeZone", "Language", "Locale"]);

/**
 * A column the limits of its range or length must not be sent to: one the environment has deprecated, one that is on no
 * form (a person never types into it, such as a process path or a cached time zone code), and a whole number that is
 * really a code (a time zone, a language, a locale), where Dataverse refuses everything outside its list.
 */
function skipsEdgeCases(column: ColumnInfo): boolean {
    if (column.deprecated || !column.onForms) return true;
    return column.type === "integer" && column.format !== null && CODE_FORMATS.has(column.format);
}

/** The values to cycle through for the column, or null when it has no edge rule (the normal value is used). */
function candidates(column: ColumnInfo, room: number): Array<GeneratedValue | undefined> | null {
    switch (editableKind(column)) {
        case "text":
            return textCandidates(column, room);
        case "number":
            return numberCandidates(column);
        case "date":
            return dateCandidates(column);
        case "boolean":
            return [true, false];
        case "choice":
            return column.type === "choice" ? column.options.map((o) => o.value) : null;
        case "choices": {
            if (column.type !== "choices" || column.options.length === 0) return null;
            const values = column.options.map((o) => o.value);
            // All options at once, then the first and the last alone (one option is only one value).
            return [...new Set([values.join(","), String(values[0]), String(values.at(-1))])];
        }
        default:
            return null;
    }
}

/**
 * The edge-case value for record `number` (1-based) of a column. Undefined means "send nothing"; null means the
 * column has no edge rule and the normal value should be used. `room` is what the run prefix already takes.
 */
export function edgeValue(column: ColumnInfo, number: number, room: number, required: boolean): GeneratedValue | undefined | null {
    // A required column still needs a value, so it gets the normal one.
    if (skipsEdgeCases(column)) return required ? null : undefined;
    const all = candidates(column, room);
    if (all === null) return null;
    // A value that cannot fit (undefined) is dropped, not sent as blank; only a column that may be empty gets the empty turn.
    const values = all.filter((v): v is GeneratedValue => v !== undefined);
    if (values.length === 0) return null;
    const list: Array<GeneratedValue | undefined> = required ? values : [...values, undefined];
    return list[(number - 1) % list.length];
}
