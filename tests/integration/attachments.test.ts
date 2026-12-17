/**
 * Notes, activities and pictures. A note and an activity are ordinary tables that point at the record they belong to
 * through a lookup with many targets ("regarding"), so the metadata is all the designer needs for them. What is new is
 * the content of a file: the "file" setting writes a small valid sample file as base64 into an image column or into
 * the text column of an attachment, and fills the file name and type next to it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    connect,
    createCollection,
    editableKind,
    emptyScenario,
    fitsColumn,
    formatSetting,
    parseCollection,
    parseSetting,
    serializeCollection,
    setCount,
    setField,
    validateScenario,
    type CommandResult,
    type Scenario,
} from "../../src/core/plan";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { A } from "../../src/adapters/fake/fixtures/rawBuilders";
import { executeRun } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-17T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "annotation", "task"]) tables[table] = await loadTableDetail(client, table);
});

const column = (table: string, name: string): ColumnInfo => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

const ok = (result: CommandResult): Scenario => {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
};

/** A contact with a note (and optionally a task) that belongs to it. */
function contactWith(table: "annotation" | "task"): Scenario {
    const s = addNode(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, table, { x: 300, y: 0 }).scenario;
    const lookup = table === "annotation" ? "objectid" : "regardingobjectid";
    return ok(connect(s, { from: "n2", column: lookup, to: "n1" }, tables[table]?.lookups ?? []));
}

const withFile = (s: Scenario, table: string, name: string, text: string) =>
    ok(setField(s, "n2", column(table, name), parseSetting(column(table, name), text)));

describe("a picture in an image column", () => {
    it("is a column a file setting fills, typed as file(png)", () => {
        const picture = column("contact", "entityimage");
        expect(picture.type).toBe("image");
        expect(editableKind(picture)).toBe("image");
        expect(parseSetting(picture, "file(png)")).toEqual({ kind: "file", format: "png" });
        expect(formatSetting({ kind: "file", format: "png" }, picture)).toBe("file(png)");
        // Typed text is no picture, and a picture is nothing but a png.
        expect(parseSetting(picture, "bild.png")).toEqual({ kind: "fixed", value: "bild.png" });
        expect(fitsColumn(picture, { kind: "fixed", value: "bild.png" })).toBe(false);
        expect(fitsColumn(picture, { kind: "file", format: "pdf" })).toBe(false);
    });

    it("is written as base64 and accepted by the environment", async () => {
        const picture = column("contact", "entityimage");
        let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
        s = setCount(ok(setField(s, "n1", picture, { kind: "file", format: "png" })), "n1", 2);
        expect(validateScenario(s, tables, [])).toEqual([]);
        const writer = createFakeDataverseWriter();
        const result = await executeRun(s, tables, writer, { seed: 1, now });
        expect(result).toMatchObject({ created: 2, failed: 0 });
        const [first, second] = [...writer.records.values()].map((r) => String(r.values.entityimage));
        expect(first?.startsWith("iVBORw0KGgo")).toBe(true);
        expect(first).not.toBe(second);
    });
});

describe("a note", () => {
    it("belongs to the record it points to, through the lookup that can point to any table", async () => {
        const s = contactWith("annotation");
        expect(tables.annotation?.lookups.find((l) => l.column === "objectid")?.targets.map((t) => t.table)).toEqual(["account", "contact"]);
        const writer = createFakeDataverseWriter();
        const result = await executeRun(
            ok(setField(s, "n2", column("annotation", "notetext"), { kind: "fixed", value: "Rückruf vereinbart" })),
            tables,
            writer,
            {
                seed: 1,
                now,
            },
        );
        expect(result).toMatchObject({ created: 2, failed: 0 });
        expect(String(writer.requests[1]?.values["objectid_contact@odata.bind"])).toMatch(/^\/contacts\(/);
    });

    it("carries a sample file as an attachment, with the name and type filled in", async () => {
        const s = withFile(contactWith("annotation"), "annotation", "documentbody", "file(pdf)");
        expect(validateScenario(s, tables, [])).toEqual([]);
        const [, note] = previewRun(s, tables, { seed: 1, now }).records;
        expect(note?.values).toMatchObject({ filename: "testdata-1.pdf", mimetype: "application/pdf" });
        expect(String(note?.values.documentbody).startsWith("JVBERi0")).toBe(true);
        const writer = createFakeDataverseWriter();
        expect(await executeRun(s, tables, writer, { seed: 1, now })).toMatchObject({ created: 2, failed: 0 });
    });

    it("keeps the file name the card sets, and names each record's file by its number", () => {
        let s = setCount(withFile(contactWith("annotation"), "annotation", "documentbody", "file(txt)"), "n2", 2);
        s = withFile(s, "annotation", "filename", "vertrag.txt");
        const notes = previewRun(s, tables, { seed: 1, now }).records.filter((r) => r.nodeId === "n2");
        expect(notes.map((r) => r.values.filename)).toEqual(["vertrag.txt", "vertrag.txt"]);
        expect(notes.map((r) => r.values.mimetype)).toEqual(["text/plain", "text/plain"]);
        const numbered = setCount(withFile(contactWith("annotation"), "annotation", "documentbody", "file(csv)"), "n2", 2);
        expect(
            previewRun(numbered, tables, { seed: 1, now })
                .records.filter((r) => r.nodeId === "n2")
                .map((r) => r.values.filename),
        ).toEqual(["testdata-1.csv", "testdata-2.csv"]);
    });

    it("says when the file is too big for the column, or the column holds no file", () => {
        // The subject is short text: a picture does not fit; a number column takes no file at all.
        const subject = column("annotation", "subject");
        expect(fitsColumn(subject, { kind: "file", format: "png" })).toBe(false);
        expect(fitsColumn(column("annotation", "documentbody"), { kind: "file", format: "png" })).toBe(true);
        expect(fitsColumn(column("task", "scheduledend"), { kind: "file", format: "txt" })).toBe(false);
    });
});

describe("an activity", () => {
    it("is regarding the record it points to, and is a task with a due date and a description", async () => {
        let s = contactWith("task");
        s = ok(setField(s, "n2", column("task", "description"), { kind: "fixed", value: "Angebot nachfassen" }));
        s = ok(setField(s, "n2", column("task", "scheduledend"), { kind: "fixed", value: "today+3d" }));
        const writer = createFakeDataverseWriter();
        expect(await executeRun(s, tables, writer, { seed: 1, now })).toMatchObject({ created: 2, failed: 0 });
        const task = writer.requests.find((r) => r.table === "task");
        expect(String(task?.values["regardingobjectid_contact_task@odata.bind"])).toMatch(/^\/contacts\(/);
        expect(task?.values.scheduledend).toBe("2026-12-20T00:00:00Z");
    });
});

describe("a file in a collection file and in validation", () => {
    it("is kept when a plan is exported and imported again", () => {
        const s = withFile(contactWith("annotation"), "annotation", "documentbody", "file(pdf)");
        const collection = createCollection("Notizen", [s]);
        expect(parseCollection(serializeCollection(collection))).toEqual({ ok: true, collection });
    });

    it("names a format that is none of the sample files", () => {
        const s = withFile(contactWith("annotation"), "annotation", "documentbody", "file(pdf)");
        const json = JSON.parse(serializeCollection(createCollection("Notizen", [s]))) as {
            scenarios: Array<{ nodes: Array<{ fields: Record<string, unknown> }> }>;
        };
        json.scenarios[0]!.nodes[1]!.fields.documentbody = { kind: "file", format: "gif" };
        const result = parseCollection(JSON.stringify(json));
        expect(result).toMatchObject({ ok: false, error: "invalid-content" });
        expect(!result.ok && result.detail).toContain("must be one of png, txt, csv, pdf");
    });

    it("is flagged when the column cannot hold it, instead of being replaced by a generated value", () => {
        // The commands refuse such a setting, so it is put on the card the way an imported file could.
        const base = contactWith("annotation");
        const s = {
            ...base,
            nodes: base.nodes.map((n) => (n.id === "n2" ? { ...n, fields: { subject: { kind: "file" as const, format: "png" as const } } } : n)),
        };
        expect(validateScenario(s, tables, []).map((i) => `${i.code}:${String(i.column)}`)).toContain("invalid-value:subject");
    });
});

describe("an attachment whose file name and type are required", () => {
    it("still gets the name and type that match its content", async () => {
        const required = createFakeDataverseClient({
            ...demoEnvironment,
            attributes: {
                ...demoEnvironment.attributes,
                annotation: (demoEnvironment.attributes.annotation ?? []).map((a) =>
                    a.LogicalName === "filename"
                        ? A.text("filename", "Dateiname", 255, { required: "ApplicationRequired" })
                        : a.LogicalName === "mimetype"
                          ? A.text("mimetype", "MIME-Typ", 256, { required: "ApplicationRequired" })
                          : a,
                ),
            },
        });
        const detail = { ...tables, annotation: await loadTableDetail(required, "annotation") };
        const s = withFile(contactWith("annotation"), "annotation", "documentbody", "file(csv)");
        const [, note] = previewRun(s, detail, { seed: 1, now }).records;
        expect(note?.values).toMatchObject({ filename: "testdata-1.csv", mimetype: "text/csv" });
    });
});

describe("an attachment table whose name column is the file name", () => {
    it("keeps the run prefix in that column and still writes the file", async () => {
        const named = createFakeDataverseClient({
            ...demoEnvironment,
            attributes: {
                ...demoEnvironment.attributes,
                annotation: (demoEnvironment.attributes.annotation ?? []).map((a) =>
                    a.LogicalName === "filename"
                        ? A.text("filename", "Dateiname", 255, { primaryName: true })
                        : a.LogicalName === "subject"
                          ? A.text("subject", "Titel", 500)
                          : a,
                ),
            },
        });
        const detail = { ...tables, annotation: await loadTableDetail(named, "annotation") };
        const s = withFile(contactWith("annotation"), "annotation", "documentbody", "file(txt)");
        const { runId, records } = previewRun(s, detail, { seed: 1, now });
        expect(String(records[1]?.values.filename).startsWith(`TDG-${runId}-`)).toBe(true);
        expect(records[1]?.values).toMatchObject({ mimetype: "text/plain" });
        expect(String(records[1]?.values.documentbody).length).toBeGreaterThan(0);
        // A file in the name column itself is refused.
        const base = contactWith("annotation");
        const onName = {
            ...base,
            nodes: base.nodes.map((n) => (n.id === "n2" ? { ...n, fields: { filename: { kind: "file" as const, format: "txt" as const } } } : n)),
        };
        expect(validateScenario(onName, detail, []).map((i) => `${i.code}:${String(i.column)}`)).toContain("invalid-value:filename");
    });
});

describe("an image column the generator fills", () => {
    it("gets a picture when the card only names the column", () => {
        const picture = column("contact", "entityimage");
        const s = ok(setField(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", picture, { kind: "generated" }));
        expect(String(previewRun(s, tables, { seed: 1, now }).records[0]?.values.entityimage).startsWith("iVBORw0KGgo")).toBe(true);
    });
});
