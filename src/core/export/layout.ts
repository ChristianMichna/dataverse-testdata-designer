/** What the language files share: the shape of the generated text and the comment at the top of a file. */
import { runPrefix } from "../plan";
import type { ExportModel } from "./model";

export const INDENT = "    ";
/** The width at which a record is written on one line at most. */
export const WIDTH = 120;
/** Requests in flight at once, like the tool's own run: fast enough for test data and gentle on Dataverse's service protection limits. */
export const PARALLEL = 4;

/** `code` with every line that holds something moved in by `by`. */
export const indented = (code: string, by: string) =>
    code
        .split("\n")
        .map((line) => (line === "" ? line : by + line))
        .join("\n");

/** A name or text as one line that cannot end a comment. */
const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, " ").replaceAll("*/", "* /");

/**
 * The lines of the comment at the top of a file. `usage` says how to call the generated code in the language;
 * `cleanup` is the name of its cleanup in that language.
 */
export function headerLines(name: string, model: ExportModel, date: string, usage: string[], cleanup: string): string[] {
    return [
        `Test data for "${oneLine(name)}": ${String(model.totalRecords)} records, made with Dataverse Testdata Designer on ${date}.`,
        "",
        ...usage,
        "",
        `Every record's name starts with ${runPrefix("<RunID>")}, new for every call, so parallel runs never meet. The values are fixed as of the export`,
        "(relative dates are resolved then) and the same every time. If a run is cut short, a bulk-delete job on that prefix removes what is left.",
        ...(model.createsInvoices
            ? [`Invoices that Dataverse creates for invoiced orders are not known to ${cleanup}; the bulk-delete job finds them by their prefix.`]
            : []),
    ];
}
