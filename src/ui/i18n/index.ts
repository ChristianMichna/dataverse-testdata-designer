/**
 * Languages of the tool. To add one: create a file like `de.ts` that satisfies `Messages`
 * and register it in CATALOGS. The compiler lists every text the new file still lacks.
 */
import { de } from "./de";
import { en, type Messages } from "./en";

export type { Messages } from "./en";

export const CATALOGS = { en, de } satisfies Record<string, Messages>;

export type Locale = keyof typeof CATALOGS;

/** Used when none of the system's languages is one the tool speaks. */
export const FALLBACK_LOCALE: Locale = "en";

const isSupported = (language: string): language is Locale => Object.hasOwn(CATALOGS, language);

/**
 * The language to show: the first of the user's preferred languages (most wanted first, as in
 * `navigator.languages`) that the tool speaks, else English. Regions are ignored: "de-AT" is "de".
 */
export function resolveLocale(preferred: readonly string[]): Locale {
    for (const tag of preferred) {
        const language = tag.toLowerCase().split(/[-_]/)[0] ?? "";
        if (isSupported(language)) return language;
    }
    return FALLBACK_LOCALE;
}
