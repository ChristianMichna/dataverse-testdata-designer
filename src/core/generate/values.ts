/**
 * Default values per column type that respect the column's metadata: length, format, range,
 * precision and options. Realistic German names and places come from Faker, driven by our
 * seeded Random. Column names only pick a fitting kind of text; no table is special-cased.
 */
import { base, de, en, fr, Faker } from "@faker-js/faker";
import type { ColumnInfo } from "../metadata";
import { DEFAULT_LOCALE, editableKind, maxLengthOf, sampleFile, type DataLocale, type FakerCategory } from "../plan";
import { integerIn, type Random } from "./random";

export type GeneratedValue = string | number | boolean;

/** Numbers stay in a readable window when the column allows a huge range. */
const NUMBER_WINDOW = 1000;
const DATE_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

const LOCALES = { de, en, fr } as const;

export function createFaker(random: Random, locale: DataLocale = DEFAULT_LOCALE): Faker {
    return new Faker({ locale: [LOCALES[locale], base], randomizer: { next: () => random.next(), seed: () => undefined } });
}

/**
 * Values that can never reach a real person: e-mail and web addresses under the reserved top-level
 * domain .invalid (RFC 2606), phone numbers from the ranges the authorities keep for fiction. A flow
 * or a mailing that runs on the test records then has nobody to write to.
 */
const FICTIONAL_PHONE: Record<DataLocale, (faker: Faker) => string> = {
    de: (f) => `030 23125 ${f.string.numeric(3)}`,
    en: (f) => `+1 555 01${f.string.numeric(2)}`,
    fr: (f) => `01 99 00 ${f.string.numeric(2)} ${f.string.numeric(2)}`,
};

const SAFE_FORMATS: readonly string[] = ["Email", "Phone", "Url"];
const SAFE_SUFFIXES = ["@example.invalid", ".example.invalid"] as const;

/**
 * Fits an address into `limit` characters without ever cutting into the reserved domain: a long name is
 * shortened before the domain, and a phone number or address that cannot fit at all is left out, because
 * a cut number or a cut domain (".example.in") could belong to a real person.
 */
function fitSafe(text: string, limit: number): string | undefined {
    if (text.length <= limit) return text;
    const suffix = SAFE_SUFFIXES.find((s) => text.endsWith(s));
    if (!suffix) return undefined;
    const minimum = text.startsWith("https://") ? "https://".length : 0;
    const head = text
        .slice(0, text.length - suffix.length)
        .slice(0, Math.max(0, limit - suffix.length))
        .replace(/[-.]+$/, "");
    return head.length > minimum ? head + suffix : undefined;
}

/** Lower-case letters, digits and hyphens only, so any name makes a valid host or user name. */
const slug = (text: string, fallback: string) =>
    text
        .toLowerCase()
        .replaceAll("ß", "ss")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || fallback;

const safeEmail = (faker: Faker) => `${slug(faker.person.firstName(), "user")}.${slug(faker.person.lastName(), "test")}@example.invalid`;
const safeUrl = (faker: Faker) => `https://${slug(faker.word.noun(), "site")}.example.invalid`;

/** Text that fits the column's name and format; the first matching rule wins. */
const TEXT_RULES: Array<{ match: RegExp; make: (faker: Faker) => string }> = [
    { match: /first.?name|vorname/, make: (f) => f.person.firstName() },
    { match: /last.?name|nachname|surname/, make: (f) => f.person.lastName() },
    { match: /full.?name/, make: (f) => f.person.fullName() },
    { match: /city|stadt|\bort\b/, make: (f) => f.location.city() },
    { match: /street|straße|strasse|line1/, make: (f) => f.location.streetAddress() },
    { match: /postal|zip|\bplz\b/, make: (f) => f.location.zipCode() },
    { match: /country|\bland\b/, make: (f) => f.location.country() },
];

/** The kinds of fake text a "faker" setting can ask for. E-mail, phone and web addresses stay in the reserved ranges. */
const FAKER_TEXT: Record<FakerCategory, (faker: Faker, locale: DataLocale) => string> = {
    firstName: (f) => f.person.firstName(),
    lastName: (f) => f.person.lastName(),
    fullName: (f) => f.person.fullName(),
    company: (f) => f.company.name(),
    jobTitle: (f) => f.person.jobTitle(),
    city: (f) => f.location.city(),
    street: (f) => f.location.streetAddress(),
    zipCode: (f) => f.location.zipCode(),
    country: (f) => f.location.country(),
    email: (f) => safeEmail(f),
    phone: (f, locale) => FICTIONAL_PHONE[locale](f),
    url: (f) => safeUrl(f),
    word: (f) => f.lorem.word(),
    sentence: (f) => f.lorem.sentence(),
};

const SAFE_CATEGORIES: readonly FakerCategory[] = ["email", "phone", "url"];

/** A value of the chosen category for a text column, shortened to fit it (leaving `room`). */
export function fakerValue(column: ColumnInfo, category: FakerCategory, faker: Faker, locale: DataLocale, room = 0): string | undefined {
    return fitText(column, FAKER_TEXT[category](faker, locale), room, SAFE_CATEGORIES.includes(category));
}

/** The text cut to the column's length less `room`; an address that is cut would be a different address, so it is left out. */
function fitText(column: ColumnInfo, text: string, room: number, safeAddress = false): string | undefined {
    const max = maxLengthOf(column);
    if (max === null) return text;
    const limit = Math.max(0, max - room);
    return safeAddress ? fitSafe(text, limit) : text.slice(0, limit).trimEnd();
}

function textValue(column: ColumnInfo, faker: Faker, locale: DataLocale): string {
    const format = column.type === "text" ? column.format : null;
    if (format === "Email") return safeEmail(faker);
    if (format === "Phone") return FICTIONAL_PHONE[locale](faker);
    if (format === "Url") return safeUrl(faker);
    if (column.type === "memo") return faker.lorem.sentences(2);
    const name = `${column.logicalName} ${column.displayName}`.toLowerCase();
    const rule = TEXT_RULES.find((r) => r.match.test(name));
    if (rule) return rule.make(faker);
    return column.isPrimaryName ? faker.company.name() : faker.lorem.words(3);
}

function numberValue(column: ColumnInfo, random: Random): number | undefined {
    if (column.type !== "integer" && column.type !== "bigint" && column.type !== "decimal" && column.type !== "double" && column.type !== "money") {
        return undefined;
    }
    const min = column.min ?? 0;
    const max = column.max ?? min + NUMBER_WINDOW;
    const low = Math.min(Math.max(0, min), max);
    const high = Math.min(max, low + NUMBER_WINDOW);
    if (column.type === "integer" || column.type === "bigint") return integerIn(random, Math.ceil(low), Math.floor(high));
    const digits = column.precision ?? 2;
    const value = Number((low + random.next() * (high - low)).toFixed(digits));
    return Math.min(Math.max(value, min), max);
}

/** The chance that a generated multi-select value contains a given option. */
const OPTION_CHANCE = 0.5;

/** A non-empty set of the options as the comma-separated values Dataverse takes; undefined when the column has no options. */
function someOptions(options: readonly { value: number }[], random: Random): string | undefined {
    const picked = options.filter(() => random.next() < OPTION_CHANCE);
    const fallback = options[integerIn(random, 0, options.length - 1)];
    const chosen = picked.length > 0 || !fallback ? picked : [fallback];
    return chosen.length > 0 ? chosen.map((o) => o.value).join(",") : undefined;
}

function dateValue(column: ColumnInfo, random: Random, now: Date): string | undefined {
    if (column.type !== "datetime") return undefined;
    const offset = integerIn(random, -DATE_WINDOW_DAYS, DATE_WINDOW_DAYS) * DAY_MS + integerIn(random, 8 * 60, 18 * 60) * 60_000;
    const iso = new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS + offset).toISOString();
    return column.dateOnly ? iso.slice(0, 10) : iso.slice(0, 16);
}

/**
 * A value for one record, or undefined for columns that take no value (lookups, status,
 * read-only and system columns). `room` shortens text, e.g. to leave space for the run prefix.
 */
export function generateValue(
    column: ColumnInfo,
    random: Random,
    faker: Faker,
    now: Date,
    room = 0,
    locale: DataLocale = DEFAULT_LOCALE,
): GeneratedValue | undefined {
    switch (editableKind(column)) {
        case "text":
            return fitText(
                column,
                textValue(column, faker, locale),
                room,
                column.type === "text" && column.format !== null && SAFE_FORMATS.includes(column.format),
            );
        case "number":
            return numberValue(column, random);
        case "boolean":
            return random.next() < 0.5;
        case "choice":
            return column.type === "choice" && column.options.length > 0 ? column.options[integerIn(random, 0, column.options.length - 1)]?.value : undefined;
        case "choices":
            return column.type === "choices" ? someOptions(column.options, random) : undefined;
        case "date":
            return dateValue(column, random, now);
        case "image":
            return sampleFile("png", integerIn(random, 1, 360)).content;
        case null:
            return undefined;
    }
}
