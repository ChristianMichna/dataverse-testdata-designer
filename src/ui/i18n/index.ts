/**
 * Languages of the tool. To add one: create a file like `de.ts` that satisfies `Messages`
 * and register it in CATALOGS. The compiler lists every text the new file still lacks.
 */
import { de } from "./de";
import { en, type Messages } from "./en";

export type { Messages } from "./en";

export const CATALOGS = { en, de } satisfies Record<string, Messages>;

export type Locale = keyof typeof CATALOGS;

/** What everyone starts with, whatever their system language is. */
const DEFAULT_LOCALE: Locale = "en";

const isSupported = (language: unknown): language is Locale => typeof language === "string" && Object.hasOwn(CATALOGS, language);

/** The language to show: the one the user saved if the tool speaks it, else English. */
export function chooseLocale(saved: unknown): Locale {
    return isSupported(saved) ? saved : DEFAULT_LOCALE;
}
