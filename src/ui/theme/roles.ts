/**
 * The semantic roles every theme must define. Components use only these custom
 * properties, never colour values, so a new theme is one CSS file in ./themes.
 * tests/theme/themes.test.ts checks every theme against this list and WCAG contrast.
 */
export const THEME_ROLES = [
    "font-sans",
    "font-head",
    "font-mono",
    "bg",
    "surface",
    "surface-2",
    "line",
    "line-2",
    "ink",
    "muted",
    "placeholder",
    "accent",
    "accent-ink",
    "accent-tint",
    "accent-text",
    "ok",
    "ok-tint",
    "lane",
    "grid",
    "radius",
    "radius-card",
    "shadow-card",
    "shadow-selected",
    "scrim",
] as const;

export type ThemeRole = (typeof THEME_ROLES)[number];

/** Text/background pairs that must reach WCAG AA (4.5:1) in every theme. */
export const CONTRAST_PAIRS: Array<[text: ThemeRole, background: ThemeRole]> = [
    ["ink", "bg"],
    ["ink", "surface"],
    ["ink", "surface-2"],
    ["muted", "surface"],
    ["muted", "bg"],
    ["muted", "surface-2"],
    ["placeholder", "bg"],
    ["placeholder", "surface"],
    ["placeholder", "surface-2"],
    ["accent-ink", "accent"],
    ["ink", "accent-tint"],
    ["accent-text", "accent-tint"],
    ["accent-text", "surface"],
    ["ink", "ok-tint"],
    ["ok", "surface"],
];

/** Colours that draw lines and symbols (canvas links, arrowheads, focus) must stand out from the canvas by 3:1 (WCAG 1.4.11). */
export const GRAPHIC_PAIRS: Array<[graphic: ThemeRole, background: ThemeRole]> = [
    ["ink", "bg"],
    ["muted", "bg"],
    ["accent", "bg"],
    ["ok", "surface-2"],
    ["accent", "surface-2"],
];
