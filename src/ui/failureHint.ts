import { failureKind } from "../core/run";
import type { Messages } from "./i18n";

/** What probably happened and what to do about a failed record, or null when its text is not one the tool knows. */
export function failureHint(message: string, m: Messages["run"]): string | null {
    const kind = failureKind(message);
    return kind === null ? null : m.hints[kind];
}
