/**
 * Wording for column metadata in the columns tab. Pure functions, so the
 * table component stays a plain mapping from data to cells.
 */
import { isRequired, type ColumnInfo, type TableDetail } from "../core/metadata";
import { formatSetting, optionLabels, type FieldSetting, type FixedValue } from "../core/plan";
import type { Messages } from "./i18n";

type NameOf = (logicalName: string) => string;

const withSize = (label: string, size: number | null) => (size === null ? label : `${label} (${size})`);

/** Short type label, e.g. "Text (50)", "Choice (4)" or "Lookup → Contact". */
export function typeLabel(column: ColumnInfo, tableName: NameOf, m: Messages): string {
    const t = m.columnInfo;
    switch (column.type) {
        case "text":
            return withSize(t.textFormats[column.format ?? ""] ?? t.text, column.maxLength);
        case "memo":
            return withSize(t.multiline, column.maxLength);
        case "integer":
        case "bigint":
        case "decimal":
        case "double":
        case "money":
            return t.numberKinds[column.type];
        case "boolean":
            return t.boolean;
        case "datetime":
            return column.dateOnly ? t.date : t.dateTime;
        case "choice":
            return t.choice(column.options.length);
        case "choices":
            return t.choices(column.options.length);
        case "state":
            return t.state(column.options.length);
        case "status":
            return t.status(column.options.length);
        case "lookup":
        case "customer":
        case "owner":
            return `${t.lookupKinds[column.type]} → ${column.targets.map(tableName).join(", ")}`;
        case "image":
            return t.image;
        case "uniqueidentifier":
            return t.id;
        case "other":
            return column.rawType;
    }
}

export function requiredLabel(column: ColumnInfo, m: Messages): string {
    if (isRequired(column)) return m.columnInfo.required;
    if (column.requiredLevel === "recommended") return m.columnInfo.recommended;
    return "";
}

const range = (min: number | null, max: number | null, m: Messages) => (min === null || max === null ? "" : m.columnInfo.range(min, max));

/** The constraints a generator has to respect, in one line. */
export function detailsLabel(column: ColumnInfo, detail: TableDetail, m: Messages): string {
    const parts: string[] = [];
    if (!column.isValidForCreate) parts.push(m.columnInfo.notSettable);
    switch (column.type) {
        case "integer":
        case "bigint":
            parts.push(range(column.min, column.max, m));
            break;
        case "decimal":
        case "double":
        case "money":
            parts.push(range(column.min, column.max, m));
            if (column.precision !== null) parts.push(m.columnInfo.decimals(column.precision));
            break;
        case "boolean":
            parts.push(`${column.trueOption.label} / ${column.falseOption.label}`);
            break;
        case "choice":
        case "choices":
        case "state":
            parts.push(column.options.map((o) => o.label).join(", "));
            break;
        case "status": {
            const state = detail.columns.find((c) => c.type === "state");
            const stateName = (value: number) => (state?.type === "state" ? state.options.find((o) => o.value === value)?.label : undefined) ?? String(value);
            parts.push(column.options.map((o) => `${o.label} (${stateName(o.state)})`).join(", "));
            break;
        }
        case "lookup":
        case "customer":
        case "owner": {
            const lookup = detail.lookups.find((l) => l.column === column.logicalName);
            if (lookup) parts.push(lookup.targets.map((t) => `${t.navigationProperty}@odata.bind`).join(", "));
            break;
        }
        default:
            break;
    }
    return parts.filter(Boolean).join(" · ");
}

/** A value as the user reads it: the label of a choice or yes/no option, the value itself for anything else. */
function valueText(column: ColumnInfo, value: FixedValue): string {
    if (column.type === "boolean") return value === true ? column.trueOption.label : column.falseOption.label;
    if (column.type === "choice") return column.options.find((o) => o.value === value)?.label ?? String(value);
    if (column.type === "choices") return optionLabels(column.options, value);
    return String(value);
}

/** What a card shows for a column's setting: the fixed value as the user reads it, the pattern, the list, or "automatic". */
export function settingText(column: ColumnInfo, setting: FieldSetting | undefined, m: Messages): string {
    if (setting === undefined || setting.kind === "generated") return m.fieldValue.automatic;
    if (setting.kind === "fixed") return valueText(column, setting.value);
    if (setting.kind === "list") return setting.items.map((i) => valueText(column, i.value) + (i.weight === 1 ? "" : `*${String(i.weight)}`)).join(" | ");
    return formatSetting(setting);
}

/** True when the user gave the column a value or a pattern; "automatic" and a column without a setting are not chosen values. */
export function isChosen(setting: FieldSetting | undefined): boolean {
    return setting !== undefined && setting.kind !== "generated";
}
