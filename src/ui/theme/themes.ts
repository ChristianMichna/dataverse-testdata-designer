export interface ThemeInfo {
    id: string;
    mode: "light" | "dark";
}

/** Registered themes. Adding one: a CSS file in ./themes plus an entry here. */
export const THEMES: readonly ThemeInfo[] = [
    { id: "werkbank", mode: "light" },
    { id: "werkbank-abend", mode: "dark" },
];

/** The first registered theme of the host's light or dark mode. A theme picker can add a user choice later. */
export function resolveTheme(hostMode: "light" | "dark"): string {
    return THEMES.find((t) => t.mode === hostMode)?.id ?? "werkbank";
}
