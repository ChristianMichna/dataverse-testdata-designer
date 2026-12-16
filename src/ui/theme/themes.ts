export interface ThemeInfo {
    id: string;
    mode: "light" | "dark";
}

/** Registered themes. Adding one: a CSS file in ./themes plus an entry here. */
export const THEMES: readonly ThemeInfo[] = [
    { id: "werkbank", mode: "light" },
    { id: "werkbank-abend", mode: "dark" },
];

/** The first registered theme of the host's light or dark mode. The user's own choice goes through `themeFor`. */
export function resolveTheme(hostMode: "light" | "dark"): string {
    return THEMES.find((t) => t.mode === hostMode)?.id ?? "werkbank";
}

/** What the user chose: light, dark, or "auto" to follow the host (PPTB). */
export type Appearance = "auto" | "light" | "dark";

/** The saved choice if it is one of the three, else "auto". */
export function chooseAppearance(saved: unknown): Appearance {
    return saved === "light" || saved === "dark" ? saved : "auto";
}

/** The theme to show for the user's choice; "auto" takes the host's mode. */
export function themeFor(appearance: Appearance, hostMode: "light" | "dark"): string {
    return resolveTheme(appearance === "auto" ? hostMode : appearance);
}
