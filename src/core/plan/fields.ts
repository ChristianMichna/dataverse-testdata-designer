/**
 * What a user may set on a card besides count and lookups: column values and the target
 * status. The column metadata decides what fits; nothing here knows table names.
 */
import type { ColumnInfo, StatusOption, TableDetail } from "../metadata";
import { isFakerCategory, type FieldSetting, type FileFormat, type FixedValue, type TargetStatus } from "./model";
import { isRelativeDate } from "./relativeDate";
import { sampleFileLength } from "./sampleFile";

/** How a value is entered for a column, or null when the column takes no value from the user. */
export type EditableKind = "text" | "number" | "boolean" | "choice" | "choices" | "date" | "image";

/** The kind of value a column holds, whether or not a record may be created with it; null for lookups, status and the like. */
function valueKind(column: ColumnInfo): EditableKind | null {
    switch (column.type) {
        case "text":
        case "memo":
            return "text";
        case "integer":
        case "bigint":
        case "decimal":
        case "double":
        case "money":
            return "number";
        case "boolean":
            return "boolean";
        case "choice":
            return "choice";
        case "choices":
            return "choices";
        case "datetime":
            return "date";
        case "image":
            return "image";
        default:
            // Lookups come from edges, status from the card; ids and others are generated or skipped.
            return null;
    }
}

export function editableKind(column: ColumnInfo): EditableKind | null {
    if (!column.isValidForCreate || column.attributeOf || column.isPrimaryId) return null;
    return valueKind(column);
}

/**
 * True for the columns an existing record can be found by: text, number, yes/no and choice columns (no dates, long text,
 * lookups or multi-select). The column need not take a value on create: a user is found by the full name, which cannot be written.
 * The metadata does not say whether a read-only column can be filtered; if it cannot, the run reports the failed lookup.
 */
export function canFindBy(column: ColumnInfo): boolean {
    const kind = valueKind(column);
    return (
        !column.attributeOf &&
        !column.isPrimaryId &&
        (kind === "text" || kind === "number" || kind === "boolean" || kind === "choice") &&
        column.type !== "memo"
    );
}

/** True when `value` can be searched for in the column. */
export function fitsSearchValue(column: ColumnInfo, value: FixedValue): boolean {
    return canFindBy(column) && fitsFixed(column, valueKind(column), value);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/**
 * True for an order whose target is Invoiced: ConvertSalesOrderToInvoice then creates an invoice named
 * like the order. The run (statusSteps) sends the message, the cleanup adds the invoices.
 */
export const createsInvoice = (table: string, status: TargetStatus | null) => table === "salesorder" && status?.state === 4;

/** Marks where a pattern puts the record's number, e.g. "Müller {n}". */
export const PATTERN_NUMBER = "{n}";

/** A value of the parent record in a pattern: {lookup column.column of the parent}, e.g. "{new_kundeid.lastname}". */
const PATTERN_REFERENCE = /\{([a-z0-9_]+)\.([a-z0-9_]+)\}/g;

export interface PatternReference {
    token: string;
    /** The lookup column of the card that points to the parent. */
    lookup: string;
    /** The column of the parent whose value is used. */
    column: string;
}

/** The parent values a pattern asks for. */
export function patternReferences(pattern: string): PatternReference[] {
    return [...pattern.matchAll(PATTERN_REFERENCE)].map(([token, lookup = "", column = ""]) => ({ token, lookup, column }));
}

/** Replaces each parent reference of a pattern with what `valueOf` says; the record number is not touched. */
export function fillReferences(pattern: string, valueOf: (reference: PatternReference) => string): string {
    return pattern.replace(PATTERN_REFERENCE, (token, lookup: string, column: string) => valueOf({ token, lookup, column }));
}

/** The most items a list setting holds; a list longer than that is a data file, not a setting. */
const MAX_LIST_ITEMS = 500;

/** A real calendar date and time: Date.parse alone accepts 30 February and rolls it over. */
function isRealDate(value: string): boolean {
    const time = Date.parse(value.length === 10 ? `${value}T00:00Z` : `${value}Z`);
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** The most characters a text column holds; null for other columns and unknown limits. */
export function maxLengthOf(column: ColumnInfo): number | null {
    return column.type === "text" || column.type === "memo" ? column.maxLength : null;
}

function fitsLength(column: ColumnInfo, text: string): boolean {
    const max = maxLengthOf(column);
    return max === null || text.length <= max;
}

/**
 * True when the column can hold the setting. Patterns need a text column. Their length is a first
 * filter with a one-digit number; the run prefix and real record numbers are checked by validation.
 */
export function fitsColumn(column: ColumnInfo, setting: FieldSetting): boolean {
    const kind = editableKind(column);
    if (setting.kind === "generated") return kind !== null;
    switch (setting.kind) {
        case "pattern":
            // A reference is as long as the parent's value, which is not known here; validation checks the reference itself.
            return kind === "text" && fitsLength(column, fillReferences(setting.pattern, () => "").replaceAll(PATTERN_NUMBER, "1"));
        case "list":
            return fitsList(column, setting.items);
        case "sequence":
            return kind === "number" && Number.isFinite(setting.step) && fitsFixed(column, kind, setting.start) && fitsWhole(column, setting.step);
        case "range":
            // Spreading and working days only mean something for dates.
            return (
                (kind === "number" || kind === "date") &&
                fitsFixed(column, kind, setting.min) &&
                fitsFixed(column, kind, setting.max) &&
                (kind === "date" || (!setting.spread && !setting.weekdays))
            );
        case "faker":
            return kind === "text" && isFakerCategory(setting.category);
        case "file":
            return fitsFile(column, kind, setting.format);
        case "fixed":
            return fitsFixed(column, kind, setting.value);
    }
}

/** A picture goes into an image column (as a png) or into a text column that is long enough for it; any format goes into text. */
function fitsFile(column: ColumnInfo, kind: EditableKind | null, format: FileFormat): boolean {
    if (kind === "image") return format === "png";
    const max = maxLengthOf(column);
    return kind === "text" && (max === null || sampleFileLength(format) <= max);
}

function fitsList(column: ColumnInfo, items: readonly { value: FixedValue; weight: number }[]): boolean {
    const kind = editableKind(column);
    return (
        kind !== null &&
        items.length > 0 &&
        items.length <= MAX_LIST_ITEMS &&
        items.every((i) => Number.isFinite(i.weight) && i.weight > 0 && fitsFixed(column, kind, i.value))
    );
}

/** A whole number where the column only holds whole numbers: a step of 0.5 would leave it. */
function fitsWhole(column: ColumnInfo, value: number): boolean {
    return (column.type !== "integer" && column.type !== "bigint") || Number.isInteger(value);
}

function fitsFixed(column: ColumnInfo, kind: EditableKind | null, value: FixedValue): boolean {
    switch (kind) {
        case "text":
            return typeof value === "string" && fitsLength(column, value);
        case "number":
            return typeof value === "number" && Number.isFinite(value) && fitsNumber(column, value);
        case "boolean":
            return typeof value === "boolean";
        case "choice":
            return column.type === "choice" && column.options.some((o) => o.value === value);
        case "choices":
            return column.type === "choices" && fitsOptionSet(column.options, value);
        case "date":
            if (typeof value !== "string" || column.type !== "datetime") return false;
            return isRelativeDate(value) || ((column.dateOnly ? DATE : DATE_TIME).test(value) && isRealDate(value));
        case "image":
            // A picture is written by a "file" setting; no value can be typed for it.
            return false;
        case null:
            return false;
    }
}

/** The option values a multi-select value lists: "100000000,100000002", or one option given as a number. */
export function splitOptionValues(value: FixedValue): string[] {
    return typeof value === "number" ? [String(value)] : typeof value === "string" ? value.split(",") : [];
}

/** Each value once, each one of the column's options. */
function fitsOptionSet(options: readonly { value: number }[], value: FixedValue): boolean {
    const parts = splitOptionValues(value);
    return parts.length > 0 && new Set(parts).size === parts.length && parts.every((p) => options.some((o) => String(o.value) === p));
}

function fitsNumber(column: ColumnInfo, value: number): boolean {
    if (column.type !== "integer" && column.type !== "bigint" && column.type !== "decimal" && column.type !== "double" && column.type !== "money") return false;
    const needsWhole = column.type === "integer" || column.type === "bigint";
    return (!needsWhole || Number.isInteger(value)) && (column.min === null || value >= column.min) && (column.max === null || value <= column.max);
}

export interface StatusChoice extends TargetStatus {
    stateLabel: string;
    reasonLabel: string;
}

/** The state every new record starts in (Active or Open). Other states need an update or an action after the create. */
export const INITIAL_STATE = 0;

function statusOptions(columns: readonly ColumnInfo[]): StatusOption[] {
    const status = columns.find((c) => c.type === "status");
    return status?.type === "status" ? status.options : [];
}

/** The reason a new record has when it is created without one: the initial state's default reason. */
function initialReason(columns: readonly ColumnInfo[]): number | null {
    const state = columns.find((c) => c.type === "state");
    return state?.type === "state" ? (state.options.find((o) => o.value === INITIAL_STATE)?.defaultReason ?? null) : null;
}

/**
 * The statuses a new record passes through to reach `status`, ending with it. Without enforced
 * transitions that is the target alone. With them, the shortest way through the allowed transitions
 * from the reason it is created with; null when the target cannot be reached.
 */
export function statusPath(detail: TableDetail, status: TargetStatus): TargetStatus[] | null {
    if (!detail.table.enforceStateTransitions || status.state === INITIAL_STATE) return [status];
    const start = initialReason(detail.columns);
    if (start === null) return [status];
    const options = statusOptions(detail.columns);
    const allowed = (reason: number) => {
        const next = options.find((o) => o.value === reason)?.transitions;
        return next ? options.filter((o) => next.includes(o.value)) : options;
    };
    // Breadth-first search: the first path that arrives is a shortest one.
    const seen = new Set([start]);
    const queue: Array<{ reason: number; path: TargetStatus[] }> = [{ reason: start, path: [] }];
    for (let item = queue.shift(); item; item = queue.shift()) {
        if (item.reason === status.reason) return item.path;
        for (const next of allowed(item.reason).filter((o) => !seen.has(o.value))) {
            seen.add(next.value);
            queue.push({ reason: next.value, path: [...item.path, { state: next.state, reason: next.value }] });
        }
    }
    return null;
}

/** Every status reason with the status it belongs to, in the order of the metadata. */
export function statusChoices(columns: readonly ColumnInfo[]): StatusChoice[] {
    const state = columns.find((c) => c.type === "state");
    const status = columns.find((c) => c.type === "status");
    if (state?.type !== "state" || status?.type !== "status") return [];
    return status.options.map((o) => ({
        state: o.state,
        reason: o.value,
        stateLabel: state.options.find((s) => s.value === o.state)?.label ?? String(o.state),
        reasonLabel: o.label,
    }));
}
