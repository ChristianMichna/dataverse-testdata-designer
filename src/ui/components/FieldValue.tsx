import { useId } from "react";
import { isRequired, type ColumnInfo } from "../../core/metadata";
import { editableKind, formatSetting, isRelativeDate, parseSetting, type FieldSetting } from "../../core/plan";
import { settingText } from "../fieldFormat";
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
    /** The text is the value as typed, with none of the forms of a generator (a list, seq, range, faker, a pattern): for a value that is searched for. */
    plain?: boolean;
    /** Keeps a value that was typed but not yet confirmed when the row is scrolled out of a windowed list. */
    commitOnUnmount?: boolean;
}

/** The entry of a drop-down that stands for a list of values set elsewhere. */
const SEVERAL = "several";

/** The choices of a yes/no or choice column; empty for every other column. */
function optionsOf(column: ColumnInfo): Array<{ value: string; label: string }> {
    switch (column.type) {
        case "boolean":
            return [
                { value: "true", label: column.trueOption.label },
                { value: "false", label: column.falseOption.label },
            ];
        case "choice":
        case "choices":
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

/** What the value box of a column can take, said in words; kinds that only take plain values have none. */
function hintFor(kind: ReturnType<typeof editableKind>, column: ColumnInfo, m: Messages["fieldValue"]): string | undefined {
    switch (kind) {
        case "number":
            return m.numberHint;
        case "choices":
            return m.choicesHint(
                optionsOf(column)
                    .map((o) => o.label)
                    .join("; "),
            );
        case "text":
            return m.textHint;
        case "image":
            return m.imageHint;
        default:
            return undefined;
    }
}

interface DateValueProps {
    dateOnly: boolean;
    /** True once the value is a calendar date, which the browser's date picker can show. */
    calendar: boolean;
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
 * A date input that says what empty means and takes relative dates and ranges. A native date input cannot show
 * a placeholder (it shows the browser's mask) and cannot hold text like "today+14d", so it is a text input
 * while it is empty or anything but a calendar date, and the browser's date picker once the value is one.
 */
function DateValue({ dateOnly, calendar, className, label, hint, placeholder, value, onCommit, commitOnUnmount }: DateValueProps) {
    const hintId = useId();
    return (
        <>
            <DraftInput
                commitOnUnmount={commitOnUnmount}
                type={calendar ? (dateOnly ? "date" : "datetime-local") : "text"}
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
 * columns and empty otherwise. Text with {n} becomes a pattern, e.g. "Müller {n}"; a | b, seq(…),
 * range(…) and faker(…) choose other ways to fill the column (see core/plan/fieldSyntax).
 */
export function FieldValue({ column, setting, onChange, className = "field-input", commitOnUnmount, plain = false }: FieldValueProps) {
    const messages = useMessages();
    const m = messages.fieldValue;
    const kind = editableKind(column);
    const label = m.valueFor(column.displayName);
    const placeholder = isRequired(column) || setting?.kind === "generated" ? m.automatic : m.empty;
    const current = formatSetting(setting, column);
    const fixed = (value: string | number | boolean) => onChange({ kind: "fixed", value });
    const typed = (text: string) => {
        if (!plain) onChange(parseSetting(column, text));
        else if (text === "") onChange(null);
        else fixed(kind === "number" && text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text);
    };
    const hint = plain ? undefined : hintFor(kind, column, m);
    const hintId = useId();

    switch (kind) {
        case null:
            return <span className="field-none">{noValueText(column, m)}</span>;
        case "text":
        case "number":
        case "choices":
        case "image":
            return (
                <>
                    <DraftInput
                        commitOnUnmount={commitOnUnmount}
                        // The browser's number input cannot take seq(1, 2) or a list, so only a plain value uses it.
                        type={plain && kind === "number" ? "number" : "text"}
                        inputMode={kind === "number" && !plain ? "decimal" : undefined}
                        className={className}
                        aria-label={label}
                        aria-describedby={hint ? hintId : undefined}
                        title={hint}
                        placeholder={placeholder}
                        value={current}
                        onCommit={typed}
                    />
                    {hint && (
                        <span id={hintId} className="visually-hidden">
                            {hint}
                        </span>
                    )}
                </>
            );
        case "date":
            return (
                <DateValue
                    commitOnUnmount={commitOnUnmount}
                    dateOnly={column.type === "datetime" && column.dateOnly}
                    calendar={setting?.kind === "fixed" && !isRelativeDate(current)}
                    className={className}
                    label={label}
                    hint={m.dateHint}
                    placeholder={placeholder}
                    value={current}
                    onCommit={typed}
                />
            );
        case "boolean":
        case "choice": {
            const options = optionsOf(column);
            // A list of options (from a file or an AI) has no place in a drop-down: it is shown as one more entry.
            const several = setting?.kind === "list";
            return (
                <Select
                    className={className}
                    label={label}
                    value={several ? SEVERAL : current}
                    options={[
                        { value: "", label: placeholder },
                        ...(several ? [{ value: SEVERAL, label: m.several(settingText(column, setting, messages)) }] : []),
                        ...options,
                    ]}
                    onChange={(next) => {
                        if (next === SEVERAL) return;
                        if (next === "") onChange(null);
                        else fixed(kind === "boolean" ? next === "true" : Number(next));
                    }}
                />
            );
        }
    }
}
