/**
 * German wording for column metadata in the fields tab. Pure functions, so the
 * table component stays a plain mapping from data to cells.
 */
import { isRequired, type ColumnInfo, type TableDetail } from "../../core/metadata";

type NameOf = (logicalName: string) => string;

const TEXT_FORMATS: Record<string, string> = { Email: "E-Mail", Phone: "Telefon", Url: "URL", TickerSymbol: "Tickersymbol" };
const LOOKUP_KIND = { lookup: "Lookup", customer: "Kunde", owner: "Besitzer" } as const;
const NUMBER_KIND = { integer: "Ganzzahl", bigint: "Große Ganzzahl", decimal: "Dezimalzahl", double: "Gleitkommazahl", money: "Währung" } as const;

const withSize = (label: string, size: number | null) => (size === null ? label : `${label} (${size})`);

/** Short type label, e.g. "Text (50)", "Auswahl (4)" or "Lookup → Kontakt". */
export function typeLabel(column: ColumnInfo, tableName: NameOf): string {
    switch (column.type) {
        case "text":
            return withSize(TEXT_FORMATS[column.format ?? ""] ?? "Text", column.maxLength);
        case "memo":
            return withSize("Mehrzeilig", column.maxLength);
        case "integer":
        case "bigint":
        case "decimal":
        case "double":
        case "money":
            return NUMBER_KIND[column.type];
        case "boolean":
            return "Ja/Nein";
        case "datetime":
            return column.dateOnly ? "Datum" : "Datum und Uhrzeit";
        case "choice":
            return `Auswahl (${column.options.length})`;
        case "choices":
            return `Mehrfachauswahl (${column.options.length})`;
        case "state":
            return `Status (${column.options.length})`;
        case "status":
            return `Statusgrund (${column.options.length})`;
        case "lookup":
        case "customer":
        case "owner":
            return `${LOOKUP_KIND[column.type]} → ${column.targets.map(tableName).join(", ")}`;
        case "uniqueidentifier":
            return "ID";
        case "other":
            return column.rawType;
    }
}

export function requiredLabel(column: ColumnInfo): string {
    if (isRequired(column)) return "Pflicht";
    if (column.requiredLevel === "recommended") return "Empfohlen";
    return "";
}

const range = (min: number | null, max: number | null) =>
    min === null || max === null ? "" : `${min.toLocaleString("de-DE")} bis ${max.toLocaleString("de-DE")}`;

/** The constraints a generator has to respect, in one line. */
export function detailsLabel(column: ColumnInfo, detail: TableDetail): string {
    const parts: string[] = [];
    if (!column.isValidForCreate) parts.push("nicht beim Anlegen setzbar");
    switch (column.type) {
        case "integer":
        case "bigint":
            parts.push(range(column.min, column.max));
            break;
        case "decimal":
        case "double":
        case "money":
            parts.push(range(column.min, column.max));
            if (column.precision !== null) parts.push(`${column.precision} Nachkommastellen`);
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
