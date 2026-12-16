/** The tool's settings in the PPTB host, which keeps them per tool between sessions. */
import type { SettingsStore } from "../../core/ports";

export function createPptbSettings(settings: Pick<ToolBoxAPI.SettingsAPI, "get" | "set">): SettingsStore {
    return { get: (key) => settings.get(key) as Promise<unknown>, set: (key, value) => settings.set(key, value) };
}
