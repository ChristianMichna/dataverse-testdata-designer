/**
 * Dates relative to the day of the run, so a plan does not go stale: "today", "today+14d",
 * "today-3m", "now+2h". Units are h (hours), d (days), w (weeks), m (months) and y (years).
 * Everything is calculated in UTC, like the generated dates.
 */
const RELATIVE = /^(today|now)(?:([+-])(\d{1,5})([hdwmy]))?$/;

/** Largest amount per unit, about two centuries; keeps the result in the range Dataverse stores. */
const MAX_AMOUNT = { h: 24 * 366, d: 366 * 100, w: 52 * 100, m: 12 * 100, y: 100 } as const;
const DAY_MS = 86_400_000;

type Unit = keyof typeof MAX_AMOUNT;

interface Relative {
    base: "today" | "now";
    offset: { unit: Unit; steps: number } | null;
}

/** The parts of a relative date, or null for any other text, an amount that is too large included. */
function parse(text: string): Relative | null {
    const match = RELATIVE.exec(text);
    if (!match) return null;
    const [, base, sign, amount, unit] = match;
    if (amount === undefined || unit === undefined) return { base: base as Relative["base"], offset: null };
    if (Number(amount) > MAX_AMOUNT[unit as Unit]) return null;
    return { base: base as Relative["base"], offset: { unit: unit as Unit, steps: (sign === "-" ? -1 : 1) * Number(amount) } };
}

/** True when the text is a relative date this module can resolve. */
export function isRelativeDate(text: string): boolean {
    return parse(text) !== null;
}

/** Adds calendar months; a month that is too short ends on its last day (31 January + 1 month = 28 February). */
function addMonths(date: Date, months: number): Date {
    const result = new Date(date);
    const day = date.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
    result.setUTCDate(Math.min(day, lastDay));
    return result;
}

/** `steps` hours, days, weeks, months or years after `start`. */
function shifted(start: number, unit: Unit, steps: number): Date {
    switch (unit) {
        case "h":
            return new Date(start + steps * 3_600_000);
        case "d":
            return new Date(start + steps * DAY_MS);
        case "w":
            return new Date(start + steps * 7 * DAY_MS);
        case "m":
            return addMonths(new Date(start), steps);
        case "y":
            return addMonths(new Date(start), steps * 12);
    }
}

/**
 * The date a relative text means at `now`, as "YYYY-MM-DD" or, for a column with a time, "YYYY-MM-DDTHH:mm".
 * "today" is midnight, "now" the current minute. Returns null for text that is not a relative date.
 */
export function resolveRelativeDate(text: string, now: Date, dateOnly: boolean): string | null {
    const match = parse(text);
    if (!match) return null;
    const start = match.base === "today" ? Math.floor(now.getTime() / DAY_MS) * DAY_MS : Math.floor(now.getTime() / 60_000) * 60_000;
    const date = match.offset ? shifted(start, match.offset.unit, match.offset.steps) : new Date(start);
    const iso = date.toISOString();
    return dateOnly ? iso.slice(0, 10) : iso.slice(0, 16);
}
