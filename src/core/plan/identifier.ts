/**
 * The run identifier: every record of a run starts with TDG-<RunID>- in its prefix column, so a
 * bulk-delete job can find it. Digits, capitals and "-" are safe in FetchXML "like" conditions.
 */
import type { ColumnInfo, TableDetail } from "../metadata";

export const RUN_ID_LENGTH = 5;

/** What every run prefix starts with; cleanup of all runs matches it. */
export const RUN_PREFIX_START = "TDG-";

/** The text every record of the run starts with in its prefix column. */
export const runPrefix = (runId: string) => `${RUN_PREFIX_START}${runId}-`;

/** The "like" pattern a cleanup matches: the records of one run, or of every run when `runId` is null. */
export const runPrefixPattern = (runId: string | null) => `${runId ? runPrefix(runId) : RUN_PREFIX_START}%`;

/** Length of the run prefix, which every prefix column must have room for. */
export const PREFIX_LENGTH = runPrefix("X".repeat(RUN_ID_LENGTH)).length;

/** A text column that can be written on create and has room for at least the prefix. */
const canHoldPrefix = (c: ColumnInfo) => c.type === "text" && c.isValidForCreate && !c.attributeOf && (c.maxLength === null || c.maxLength >= PREFIX_LENGTH);

/**
 * The column that carries the prefix: the primary name when it can be written on create, else the
 * first writable required text column, else any writable text column, each with room for the
 * prefix. Null when there is none.
 */
export function prefixColumn(detail: TableDetail): string | null {
    const writable = detail.columns.filter(canHoldPrefix);
    const column = writable.find((c) => c.isPrimaryName) ?? writable.find((c) => c.requiredLevel === "required" || c.requiredLevel === "system") ?? writable[0];
    return column?.logicalName ?? null;
}
