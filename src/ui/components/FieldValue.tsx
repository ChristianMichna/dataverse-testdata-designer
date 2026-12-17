import { useId } from "react";
import { isRequired, type ColumnInfo } from "../../core/metadata";
import { editableKind, isRelativeDate, PATTERN_NUMBER, type FieldSetting } from "../../core/plan";
import type { Messages } from "../i18n";
import { useMessages } from "../i18n/useMessages";
import { DraftInput } from "./DraftInput";
import { Select } from "./Select";

interface FieldValueProps {
    column: ColumnInfo;
    setting: FieldSetting | undefined;
    onChange: (setting: FieldSetting | null) => void;
    /** Classes of the input; the places where it is used (columns tab, card) set its size. */
    className?: string;
    /** Keeps a value that was typed but not yet confirmed when the row is scrolled out of a windowed list. */
    commitOnUnmount?: boolean;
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

interface DateValueProps {
    dateOnly: boolean;
    className: string;
    label: string;
    /** Says that a relative date such as today+14d is allowed. */
    hint: string;
    placeholder: string;
    value: string;
    onCommit: (text: string) => void;
    commitOnUnmount?: boolean;
}

/**
 * A date input that says what empty means and takes relative dates. A native date input cannot show a
 * placeholder (it shows the browser's mask) and cannot hold text like "today+14d", so it is a text input
 * while it is empty or relative, and the browser's date picker once the value is a calendar date.
 */
function DateValue({ dateOnly, className, label, hint, placeholder, value, onCommit, commitOnUnmount }: DateValueProps) {
    const hintId = useId();
    return (
        <>
            <DraftInput
                commitOnUnmount={commitOnUnmount}
                type={value !== "" && !isRelativeDate(value) ? (dateOnly ? "date" : "datetime-local") : "text"}
                className={className}
                aria-label={label}
                aria-describedby={hintId}
                title={hint}
                placeholder={placeholder}
                value={value}
                onCommit={onCommit}
            />
            <span id={hintId} className="visually-hidden">
                {hint}
            </span>
        </>
    );
}

/**
 * The value of one column for every record of a card. Empty means automatic for required
 * columns and empty otherwise. Text with {n} becomes a pattern, e.g. "Müller {n}".
 */
export function FieldValue({ column, setting, onChange, className = "field-input", commitOnUnmount }: FieldValueProps) {
    const m = useMessages().fieldValue;
    const kind = editableKind(column);
    const label = m.valueFor(column.displayName);
    const placeholder = isRequired(column) || setting?.kind === "generated" ? m.automatic : m.empty;
    const current = setting === undefined || setting.kind === "generated" ? "" : setting.kind === "pattern" ? setting.pattern : String(setting.value);
    const fixed = (value: string | number | boolean) => onChange({ kind: "fixed", value });

    switch (kind) {
        case null:
            return <span className="field-none">{noValueText(column, m)}</span>;
        case "text":
            return (
                <DraftInput
                    commitOnUnmount={commitOnUnmount}
                    className={className}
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
                    commitOnUnmount={commitOnUnmount}
                    type="number"
                    className={className}
                    aria-label={label}
                    placeholder={placeholder}
                    value={current}
                    onCommit={(text) => (text === "" ? onChange(null) : fixed(Number(text)))}
                />
            );
        case "date":
            return (
                <DateValue
                    commitOnUnmount={commitOnUnmount}
                    dateOnly={column.type === "datetime" && column.dateOnly}
                    className={className}
                    label={label}
                    hint={m.dateHint}
                    placeholder={placeholder}
                    value={current}
                    onCommit={(text) => (text === "" ? onChange(null) : fixed(text))}
                />
            );
        case "boolean":
        case "choice": {
            const options = optionsOf(column);
            return (
                <Select
                    className={className}
                    label={label}
                    value={current}
                    options={[{ value: "", label: placeholder }, ...options]}
                    onChange={(next) => {
                        if (next === "") onChange(null);
                        else fixed(kind === "boolean" ? next === "true" : Number(next));
                    }}
                />
            );
        }
    }
}
