export interface ThemeInfo {
    id: string;
    mode: "light" | "dark";
}

/** Registered themes. Adding one: a CSS file in ./themes plus an entry here. */
export const THEMES: readonly ThemeInfo[] = [
    { id: "studio", mode: "light" },
    { id: "studio-graphit", mode: "dark" },
];

/** The first registered theme of the host's light or dark mode. The user's own choice goes through `themeFor`. */
export function resolveTheme(hostMode: "light" | "dark"): string {
    return THEMES.find((t) => t.mode === hostMode)?.id ?? "studio";
}

/** What the user chose: light, dark, or "auto" to follow the host (PPTB). */
export type Appearance = "auto" | "light" | "dark";

/** The saved choice if it is one of the three, else "auto". */
export function chooseAppearance(saved: unknown): Appearance {
    return saved === "light" || saved === "dark" ? saved : "auto";
}

/** Whether the theme shown for this choice is a dark one (what the light/dark switch displays). */
export function isDark(appearance: Appearance, hostMode: "light" | "dark"): boolean {
    return (appearance === "auto" ? hostMode : appearance) === "dark";
}

/** The theme to show for the user's choice; "auto" takes the host's mode. */
export function themeFor(appearance: Appearance, hostMode: "light" | "dark"): string {
    return resolveTheme(appearance === "auto" ? hostMode : appearance);
}
