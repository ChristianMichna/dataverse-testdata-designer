import type { Issue } from "../core/plan";
import type { Messages } from "./i18n";

/** What a plan problem means for the user. `columnName` is the column's display name, if the issue has one. */
export function issueText(issue: Issue, columnName: string, m: Messages): string {
    return m.problems.issues[issue.code](columnName);
}
