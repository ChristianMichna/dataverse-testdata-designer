/** Preferences in the PPTB host's per-tool settings, so they follow the user across environments. */
import type { Preferences } from "../../core/ports";

export function createPptbPreferences(settings: Pick<ToolBoxAPI.SettingsAPI, "get" | "set">): Preferences {
    return {
        get: (key) => settings.get(key) as Promise<unknown>,
        set: (key, value) => settings.set(key, value),
    };
}
