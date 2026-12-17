/**
 * The file name and type that go with an attachment. A table that keeps a file as base64 text (a note's document,
 * an e-mail attachment) has the text columns `filename` and `mimetype` next to it; when a card gives the content a
 * "file" setting and leaves these two alone, they are filled to match, so the attachment opens as what it is.
 */
import type { TableDetail } from "../metadata";
import { editableKind, fitsColumn, type PlanNode } from "../plan";
import { sampleFile } from "./sampleFile";
import type { GeneratedValue } from "./values";

const NAME = "filename";
const TYPE = "mimetype";

/** The values of `filename` and `mimetype` for record `number`; nothing when the card has no file in a text column, or the table lacks either column. */
export function attachmentValues(node: PlanNode, detail: TableDetail, number: number): Record<string, GeneratedValue> {
    const file = Object.entries(node.fields).find(([column, setting]) => {
        const info = detail.columns.find((c) => c.logicalName === column);
        return setting.kind === "file" && info !== undefined && editableKind(info) === "text" && fitsColumn(info, setting);
    })?.[1];
    if (file?.kind !== "file") return {};
    const named = detail.columns.find((c) => c.logicalName === NAME);
    const typed = detail.columns.find((c) => c.logicalName === TYPE);
    if (!named || !typed || editableKind(named) !== "text" || editableKind(typed) !== "text") return {};
    const { mimeType, extension } = sampleFile(file.format, number);
    const fileName = `testdata-${String(number)}.${extension}`;
    return {
        ...(NAME in node.fields || !fitsColumn(named, { kind: "fixed", value: fileName }) ? {} : { [NAME]: fileName }),
        ...(TYPE in node.fields || !fitsColumn(typed, { kind: "fixed", value: mimeType }) ? {} : { [TYPE]: mimeType }),
    };
}
