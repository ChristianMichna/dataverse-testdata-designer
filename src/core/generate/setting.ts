/**
 * The value one record gets from the setting the user chose for a column: a fixed value, a pattern, a
 * pick from a list, a step of a sequence, a draw from a range or a kind of fake text. Everything that
 * needs chance draws from the card's seeded Random, so the preview and the run agree.
 */
import type { Faker } from "@faker-js/faker";
import type { ColumnInfo } from "../metadata";
import {
    fillReferences,
    maxLengthOf,
    PATTERN_NUMBER,
    resolveRelativeDate,
    type DataLocale,
    type FieldSetting,
    type FixedValue,
    type PatternReference,
} from "../plan";
import { integerIn, type Random } from "./random";
import { sampleFile } from "./sampleFile";
import { fakerValue, type GeneratedValue } from "./values";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export interface SettingContext {
    random: Random;
    faker: Faker;
    now: Date;
    locale: DataLocale;
    /** 1-based number of the record within its card. */
    number: number;
    /** Characters of a text column that are already taken (the run prefix). */
    room: number;
    /** The text of a parent value that a pattern refers to; empty when the parent has none. */
    reference: (reference: PatternReference) => string;
}

/** A fixed value as it is written; a relative date ("today+14d") becomes the date it means at the time of the run. */
function fixed(column: ColumnInfo, value: FixedValue, now: Date): GeneratedValue {
    // A multi-select column is a text of option values; one option may be given as a number.
    if (column.type === "choices") return String(value);
    if (typeof value !== "string" || column.type !== "datetime") return value;
    return resolveRelativeDate(value, now, column.dateOnly) ?? value;
}

/** One of the items, a larger weight being picked more often. */
function pick(items: readonly { value: FixedValue; weight: number }[], random: Random): FixedValue | undefined {
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    let rest = random.next() * total;
    for (const item of items) {
        rest -= item.weight;
        if (rest < 0) return item.value;
    }
    return items.at(-1)?.value;
}

/** Cuts off the noise of a sum of fractions (0.1 + 0.2) without changing a value the column can hold. */
const tidy = (value: number) => Number(value.toFixed(8));

function numberIn(column: ColumnInfo, min: number, max: number, random: Random): number {
    const [low, high] = min <= max ? [min, max] : [max, min];
    if (column.type === "integer" || column.type === "bigint") return integerIn(random, Math.ceil(low), Math.floor(high));
    const digits = column.type === "decimal" || column.type === "double" || column.type === "money" ? (column.precision ?? 2) : 2;
    return Math.min(Math.max(Number((low + random.next() * (high - low)).toFixed(digits)), low), high);
}

/** The moment a range end means, in ms since 1970; null when the text is neither a relative nor a calendar date. */
function moment(text: string, now: Date, dateOnly: boolean): number | null {
    const resolved = resolveRelativeDate(text, now, dateOnly) ?? text;
    const time = Date.parse(resolved.length === 10 ? `${resolved}T00:00Z` : `${resolved}Z`);
    return Number.isNaN(time) ? null : time;
}

function dateIn(column: ColumnInfo, min: string, max: string, now: Date, random: Random): string | undefined {
    if (column.type !== "datetime") return undefined;
    const from = moment(min, now, column.dateOnly);
    const to = moment(max, now, column.dateOnly);
    if (from === null || to === null) return undefined;
    const [low, high] = from <= to ? [from, to] : [to, from];
    const unit = column.dateOnly ? DAY_MS : MINUTE_MS;
    const drawn = integerIn(random, Math.ceil(low / unit), Math.floor(high / unit)) * unit;
    const iso = new Date(drawn).toISOString();
    return column.dateOnly ? iso.slice(0, 10) : iso.slice(0, 16);
}

/**
 * The value for one record, or undefined when the setting cannot produce one for this column (the caller
 * then leaves the column out or falls back to the generator). Settings that do not fit the column are
 * checked by validation before a run, so this only has to be safe.
 */
export function settingValue(column: ColumnInfo, setting: Exclude<FieldSetting, { kind: "generated" }>, ctx: SettingContext): GeneratedValue | undefined {
    switch (setting.kind) {
        case "fixed":
            return fixed(column, setting.value, ctx.now);
        case "pattern": {
            const text = fillReferences(setting.pattern, ctx.reference).replaceAll(PATTERN_NUMBER, String(ctx.number));
            // A parent's value can be longer than the pattern promised, so the text is cut to the column.
            const max = maxLengthOf(column);
            return max === null ? text : text.slice(0, Math.max(0, max - ctx.room));
        }
        case "list": {
            const value = pick(setting.items, ctx.random);
            return value === undefined ? undefined : fixed(column, value, ctx.now);
        }
        case "sequence":
            return tidy(setting.start + setting.step * (ctx.number - 1));
        case "range":
            if (typeof setting.min === "number" && typeof setting.max === "number") return numberIn(column, setting.min, setting.max, ctx.random);
            if (typeof setting.min === "string" && typeof setting.max === "string") return dateIn(column, setting.min, setting.max, ctx.now, ctx.random);
            return undefined;
        case "faker":
            return fakerValue(column, setting.category, ctx.faker, ctx.locale, ctx.room);
        case "file":
            return sampleFile(setting.format, ctx.number).content;
    }
}
