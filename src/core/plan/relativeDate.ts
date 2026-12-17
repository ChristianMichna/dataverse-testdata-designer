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

/** True when the text is a relative date this module can resolve. */
export function isRelativeDate(text: string): boolean {
    const match = RELATIVE.exec(text);
    return match !== null && (match[3] === undefined || Number(match[3]) <= MAX_AMOUNT[match[4] as Unit]);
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

/**
 * The date a relative text means at `now`, as "YYYY-MM-DD" or, for a column with a time, "YYYY-MM-DDTHH:mm".
 * "today" is midnight, "now" the current minute. Returns null for text that is not a relative date.
 */
export function resolveRelativeDate(text: string, now: Date, dateOnly: boolean): string | null {
    if (!isRelativeDate(text)) return null;
    const [, base, sign, amount, unit] = RELATIVE.exec(text) as RegExpExecArray;
    const start = base === "today" ? Math.floor(now.getTime() / DAY_MS) * DAY_MS : Math.floor(now.getTime() / 60_000) * 60_000;
    const steps = amount === undefined ? 0 : (sign === "-" ? -1 : 1) * Number(amount);
    let date = new Date(start);
    switch (unit) {
        case "h":
            date = new Date(start + steps * 3_600_000);
            break;
        case "d":
            date = new Date(start + steps * DAY_MS);
            break;
        case "w":
            date = new Date(start + steps * 7 * DAY_MS);
            break;
        case "m":
            date = addMonths(date, steps);
            break;
        case "y":
            date = addMonths(date, steps * 12);
            break;
    }
    const iso = date.toISOString();
    return dateOnly ? iso.slice(0, 10) : iso.slice(0, 16);
}
