/**
 * The file name and type that go with an attachment. A table that keeps a file as base64 text (a note's document,
 * an e-mail attachment) has the text columns `filename` and `mimetype` next to it, which is the Dataverse convention
 * for such tables (a column-name rule, not a table rule). When a card gives the content a "file" setting and leaves
 * these two alone, they are filled to match, so the attachment opens as what it is. They are written even when
 * required, because a random name would not match the content. The name carries no run prefix: cleanup finds the
 * record by the prefix in its primary name.
 */
import type { ColumnInfo, TableDetail } from "../metadata";
import { editableKind, fitsColumn, sampleFile, type FileFormat, type PlanNode } from "../plan";
import type { GeneratedValue } from "./values";

const NAME = "filename";
const TYPE = "mimetype";

/** The format of the file the card writes into a text column that holds it, if there is one (the first, when it has several). */
function attachedFormat(node: PlanNode, detail: TableDetail): FileFormat | undefined {
    for (const [name, setting] of Object.entries(node.fields)) {
        const column = detail.columns.find((c) => c.logicalName === name);
        if (setting.kind === "file" && column && editableKind(column) === "text" && fitsColumn(column, setting)) return setting.format;
    }
    return undefined;
}

const textColumn = (detail: TableDetail, name: string): ColumnInfo | undefined => {
    const column = detail.columns.find((c) => c.logicalName === name);
    return column && editableKind(column) === "text" ? column : undefined;
};

/** The values of `filename` and `mimetype` for record `number`; nothing when the card has no file in a text column, or the table lacks either column. */
export function attachmentValues(node: PlanNode, detail: TableDetail, number: number, prefix: string | null): Record<string, GeneratedValue> {
    const format = attachedFormat(node, detail);
    const named = textColumn(detail, NAME);
    const typed = textColumn(detail, TYPE);
    if (!format || !named || !typed) return {};
    const { mimeType, extension } = sampleFile(format, number);
    const fileName = `testdata-${String(number)}.${extension}`;
    const values: Record<string, GeneratedValue> = {};
    // The column that carries the run prefix is never touched, even when it is called filename.
    const free = (name: string) => !(name in node.fields) && name !== prefix;
    if (free(NAME) && fitsColumn(named, { kind: "fixed", value: fileName })) values[NAME] = fileName;
    if (free(TYPE) && fitsColumn(typed, { kind: "fixed", value: mimeType })) values[TYPE] = mimeType;
    return values;
}
