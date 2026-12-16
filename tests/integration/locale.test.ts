/** Which language the tool speaks: the system's preferences against the languages the tool has. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CATALOGS, FALLBACK_LOCALE, resolveLocale } from "../../src/ui/i18n";

describe("resolveLocale", () => {
    it("takes the system language when the tool speaks it", () => {
        expect(resolveLocale(["de"])).toBe("de");
        expect(resolveLocale(["en"])).toBe("en");
    });

    it("matches regional variants by their language", () => {
        expect(resolveLocale(["de-AT"])).toBe("de");
        expect(resolveLocale(["en-GB"])).toBe("en");
        expect(resolveLocale(["DE_ch"])).toBe("de");
    });

    it("takes the first preference the tool speaks", () => {
        expect(resolveLocale(["fr-FR", "de-DE", "en-US"])).toBe("de");
        expect(resolveLocale(["en-US", "de-DE"])).toBe("en");
    });

    it("falls back to English when no preference is supported or none is given", () => {
        expect(resolveLocale(["fr-FR", "ja"])).toBe("en");
        expect(resolveLocale([])).toBe("en");
        expect(resolveLocale([""])).toBe("en");
        expect(FALLBACK_LOCALE).toBe("en");
    });

    it("always answers with a language that has a catalog", () => {
        fc.assert(
            fc.property(fc.array(fc.string({ maxLength: 12 }), { maxLength: 5 }), (preferred) => {
                expect(Object.keys(CATALOGS)).toContain(resolveLocale(preferred));
            }),
        );
    });
});
