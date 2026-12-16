/**
 * Every registered theme defines every semantic role, and its text colours stay
 * readable (WCAG 2.2 AA, 4.5:1) on the backgrounds they are used on.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, GRAPHIC_PAIRS, THEME_ROLES } from "../../src/ui/theme/roles";
import { THEMES, resolveTheme } from "../../src/ui/theme/themes";

function readTheme(id: string): Map<string, string> {
    const css = readFileSync(new URL(`../../src/ui/theme/themes/${id}.css`, import.meta.url), "utf8");
    return new Map([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? "", (m[2] ?? "").trim()]));
}

function luminance(hex: string): number {
    const full = hex.length === 4 ? `#${hex.slice(1).replace(/./g, (c) => c + c)}` : hex;
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(full.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

describe.each(THEMES.map((t) => [t.id]))("theme %s", (id) => {
    const roles = readTheme(id);

    it("defines every semantic role", () => {
        expect(THEME_ROLES.filter((r) => !roles.has(r))).toEqual([]);
    });

    it.each(CONTRAST_PAIRS)("keeps %s readable on %s", (text, background) => {
        expect(contrast(roles.get(text)!, roles.get(background)!)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(GRAPHIC_PAIRS)("draws %s lines visibly on %s", (graphic, background) => {
        expect(contrast(roles.get(graphic)!, roles.get(background)!)).toBeGreaterThanOrEqual(3);
    });
});

describe("theme choice", () => {
    it("follows the host's light or dark mode", () => {
        expect(resolveTheme("light")).toBe("werkbank");
        expect(resolveTheme("dark")).toBe("werkbank-abend");
    });
});
