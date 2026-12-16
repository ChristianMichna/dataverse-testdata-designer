import type { Issue, IssueCode } from "../core/plan";

/** What a plan problem means for the user. `column` is the column's display name, if the issue has one. */
const TEXT: Record<IssueCode, (column: string) => string> = {
    "table-unavailable": () => "Die Tabelle ist in dieser Umgebung nicht verfügbar.",
    "unknown-column": (c) => `Die Spalte „${c}“ gibt es in dieser Umgebung nicht.`,
    "invalid-value": (c) => `Der Wert für „${c}“ passt nicht zur Spalte.`,
    "invalid-status": () => "Der Zielstatus passt nicht zu dieser Tabelle.",
    "unknown-lookup": (c) => `Den Verweis „${c}“ gibt es in dieser Umgebung nicht.`,
    "required-lookup": (c) => `Der Pflicht-Verweis „${c}“ ist nicht belegt.`,
    "no-prefix-column": () => "Die Tabelle hat keine beschreibbare Textspalte für das Lauf-Präfix.",
    "prefix-too-long": (c) => `„${c}“ ist zu lang, um noch das Lauf-Präfix TDG-…- aufzunehmen.`,
};

export function issueText(issue: Issue, columnName: string): string {
    return TEXT[issue.code](columnName);
}
