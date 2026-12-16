import { isRequired, type ColumnInfo } from "../../core/metadata";
import { editableKind, PATTERN_NUMBER, type FieldSetting } from "../../core/plan";
import type { Messages } from "../i18n";
import { useMessages } from "../i18n/useMessages";
import { DraftInput } from "./DraftInput";

interface FieldValueProps {
    column: ColumnInfo;
    setting: FieldSetting | undefined;
    onChange: (setting: FieldSetting | null) => void;
}

/** The choices of a yes/no or choice column; empty for every other column. */
function optionsOf(column: ColumnInfo): Array<{ value: string; label: string }> {
    switch (column.type) {
        case "boolean":
            return [
                { value: "true", label: column.trueOption.label },
                { value: "false", label: column.falseOption.label },
            ];
        case "choice":
            return column.options.map((o) => ({ value: String(o.value), label: o.label }));
        default:
            return [];
    }
}

/** Why a column takes no value here. */
function noValueText(column: ColumnInfo, m: Messages["fieldValue"]): string {
    if (column.type === "lookup" || column.type === "customer" || column.type === "owner") return m.viaLookup;
    if (column.type === "state" || column.type === "status") return m.onCard;
    return "–";
}

/**
 * The value of one column for every record of a card. Empty means automatic for required
 * columns and empty otherwise. Text with {n} becomes a pattern, e.g. "Müller {n}".
 */
export function FieldValue({ column, setting, onChange }: FieldValueProps) {
    const m = useMessages().fieldValue;
    const kind = editableKind(column);
    const label = m.valueFor(column.displayName);
    const placeholder = isRequired(column) ? m.automatic : m.empty;
    const current = setting === undefined ? "" : setting.kind === "pattern" ? setting.pattern : String(setting.value);
    const fixed = (value: string | number | boolean) => onChange({ kind: "fixed", value });

    switch (kind) {
        case null:
            return <span className="field-none">{noValueText(column, m)}</span>;
        case "text":
            return (
                <DraftInput
                    className="field-input"
                    aria-label={label}
                    placeholder={placeholder}
                    value={current}
                    onCommit={(text) => {
                        if (text === "") onChange(null);
                        else if (text.includes(PATTERN_NUMBER)) onChange({ kind: "pattern", pattern: text });
                        else fixed(text);
                    }}
                />
            );
        case "number":
            return (
                <DraftInput
                    type="number"
                    className="field-input"
                    aria-label={label}
                    placeholder={placeholder}
                    value={current}
                    onCommit={(text) => (text === "" ? onChange(null) : fixed(Number(text)))}
                />
            );
        case "date": {
            const dateOnly = column.type === "datetime" && column.dateOnly;
            return (
                <DraftInput
                    type={dateOnly ? "date" : "datetime-local"}
                    className="field-input"
                    aria-label={label}
                    value={current}
                    onCommit={(text) => (text === "" ? onChange(null) : fixed(text))}
                />
            );
        }
        case "boolean":
        case "choice": {
            const options = optionsOf(column);
            return (
                <select
                    className="field-input"
                    aria-label={label}
                    value={current}
                    onChange={(e) => {
                        const value = e.target.value;
                        if (value === "") onChange(null);
                        else fixed(kind === "boolean" ? value === "true" : Number(value));
                    }}
                >
                    <option value="">{placeholder}</option>
                    {options.map((o) => (
                        <option key={o.value} value={o.value}>
                            {o.label}
                        </option>
                    ))}
                </select>
            );
        }
    }
}
