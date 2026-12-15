export interface ThemeInfo {
    id: string;
    label: string;
    mode: "light" | "dark";
}

/** Registered themes. Adding one: a CSS file in ./themes plus an entry here. */
export const THEMES: readonly ThemeInfo[] = [
    { id: "werkbank", label: "Werkbank", mode: "light" },
    { id: "werkbank-abend", label: "Werkbank Abend", mode: "dark" },
];

/** "system" or a theme id; unknown ids fall back to "system". */
export type ThemeChoice = string;

/** "system" follows the host: the first theme of the host's mode wins. */
export function resolveTheme(choice: ThemeChoice, hostMode: "light" | "dark"): string {
    if (choice !== "system" && THEMES.some((t) => t.id === choice)) return choice;
    return THEMES.find((t) => t.mode === hostMode)?.id ?? "werkbank";
}
