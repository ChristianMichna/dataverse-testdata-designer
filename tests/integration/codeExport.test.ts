/**
 * A plan as code: the file a developer drops into an end-to-end test to create the same records. The generated code is
 * run here against a fake Web API (the fake writer behind real URLs and headers) and must leave the environment as a
 * run of the plan does. The golden files show what a developer gets to read.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter, type FakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { exportCode, type CodeLanguage } from "../../src/core/export";
import { RESERVED, variableNames } from "../../src/core/export/names";
import { createRunId } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    associate,
    connect,
    emptyScenario,
    markExisting,
    prefixColumn,
    setCount,
    setExistingFilter,
    setField,
    setStatus,
    type CommandResult,
    type Scenario,
} from "../../src/core/plan";
import { executeRun } from "../../src/core/run";
import { fakeWebApi } from "../support/fakeWebApi";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");
const seed = 7;

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage", "product", "pricelevel", "quote", "opportunity", "lead"])
        tables[table] = await loadTableDetail(client, table);
});

const ok = (result: CommandResult): Scenario => {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
};
const columns = (table: string) => tables[table]?.columns ?? [];
const column = (table: string, name: string) => {
    const found = columns(table).find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

/** Customers, their inquiries (for each customer, in a status that needs two steps) and products, linked in turn. */
function inquiries(): Scenario {
    let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 2);
    s = setCount(addNode(s, "new_anfrage", { x: 300, y: 0 }).scenario, "n2", 2);
    s = ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    s = ok(setStatus(s, "n2", { state: 1, reason: 2 }, columns("new_anfrage")));
    s = setCount(addNode(s, "product", { x: 300, y: 200 }).scenario, "n3", 3);
    return ok(associate(s, { from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "turn" }, tables));
}

/** Three quotes on a price list that exists already; the quotes are won, which takes an update and a message. */
function wonQuotes(): Scenario {
    let s = ok(markExisting(addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario, "n1", true));
    s = ok(setExistingFilter(s, "n1", column("pricelevel", "name"), "Standardpreisliste"));
    s = setCount(addNode(s, "quote", { x: 300, y: 0 }).scenario, "n2", 3);
    s = ok(connect(s, { from: "n2", column: "pricelevelid", to: "n1" }, tables.quote?.lookups ?? []));
    return ok(setStatus(s, "n2", { state: 2, reason: 4 }, columns("quote")));
}

/** A won opportunity (an unbound message that carries the record's name) and a qualified lead (a message bound to the record). */
function messages(): Scenario {
    let s = addNode(emptyScenario(), "opportunity", { x: 0, y: 0 }).scenario;
    s = ok(setStatus(s, "n1", { state: 1, reason: 3 }, columns("opportunity")));
    s = ok(setField(s, "n1", column("opportunity", "name"), { kind: "pattern", pattern: 'Chance \'Ü\' "{n}" `x` ${y} {z} back\\slash \\"quoted\\"' }));
    s = addNode(s, "lead", { x: 300, y: 0 }).scenario;
    return ok(setStatus(s, "n2", { state: 1, reason: 3 }, columns("lead")));
}

/**
 * Inquiries of a customer who exists already, linked to two new products (all with all), to a product that exists
 * already (in turn) and from another existing product (all with all): the links of every kind in one plan.
 */
function links(): Scenario {
    let s = ok(markExisting(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", true));
    s = ok(setExistingFilter(s, "n1", column("contact", "fullname"), "Erika Beispiel"));
    s = setCount(addNode(s, "new_anfrage", { x: 300, y: 0 }).scenario, "n2", 3);
    s = ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    s = setCount(addNode(s, "product", { x: 300, y: 200 }).scenario, "n3", 2);
    for (const id of ["n4", "n5"]) {
        s = ok(markExisting(addNode(s, "product", { x: 600, y: 0 }).scenario, id, true));
        s = ok(setExistingFilter(s, id, column("product", "name"), "Standardprodukt"));
    }
    s = ok(associate(s, { from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "all" }, tables));
    s = ok(associate(s, { from: "n2", to: "n4", relationship: "new_anfrage_product", mode: "turn" }, tables));
    // Two more inquiries of the same customer, linked from the other existing product, so that no pair is made twice.
    s = setCount(addNode(s, "new_anfrage", { x: 300, y: 400 }).scenario, "n6", 2);
    s = ok(connect(s, { from: "n6", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    return ok(associate(s, { from: "n5", to: "n6", relationship: "new_anfrage_product", mode: "all" }, tables));
}

const plans = { inquiries, wonQuotes, messages, links };

/** What is left in an environment, without ids: the records by table, state and values, and the links, so two environments can be compared. */
function snapshot(writer: FakeDataverseWriter) {
    const label = (id: string) => {
        const record = writer.records.get(id);
        const name = record && prefixColumn(tables[record.table] as TableDetail);
        return record ? `${record.table}:${String(name ? record.values[name] : id)}` : id;
    };
    const point = (value: unknown) => String(value).replace(/\(([0-9a-f-]{36})\)/, (_, id: string) => `(${label(id)})`);
    const records = [...writer.records.values()]
        .map((r) =>
            JSON.stringify({
                table: r.table,
                state: r.state,
                reason: r.reason,
                values: Object.fromEntries(Object.entries(r.values).map(([key, value]) => [key, key.endsWith("@odata.bind") ? point(value) : value])),
            }),
        )
        .sort();
    const links = writer.associations.map((a) => `${a.relationship}|${label(a.id)}|${label(a.otherId)}`).sort();
    return { records, links };
}

async function runOfPlan(scenario: Scenario) {
    const writer = createFakeDataverseWriter();
    await executeRun(scenario, tables, writer, { seed, now, client: createFakeDataverseClient() });
    return writer;
}

type Created = Record<string, unknown> & { runId: string; prefix: string; cleanup: () => Promise<void> };
type CreateTestData = (environmentUrl: string, token: string, runId?: string) => Promise<Created>;

/** Runs the generated code like a test would: its `fetch` is the fake Web API's. */
function load(text: string, language: "javascript" | "typescript", fetch: unknown): CreateTestData {
    const js =
        language === "typescript"
            ? ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
            : text;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the point is to run the generated file
    return new Function("fetch", `${js.replace(/^export /gm, "")}\nreturn createTestData;`)(fetch) as CreateTestData;
}

function generated(scenario: Scenario, language: CodeLanguage, name = "Plan") {
    return exportCode({ name, scenario, tables }, { language, seed, now });
}

async function runOfCode(scenario: Scenario, language: "javascript" | "typescript", runId = createRunId(seed)) {
    const writer = createFakeDataverseWriter();
    const api = fakeWebApi(createFakeDataverseClient(), writer, tables);
    const createTestData = load(generated(scenario, language).text, language, api.fetch);
    const data = await createTestData(api.environmentUrl, "token", runId);
    return { writer, api, data, createTestData };
}

describe.each(["javascript", "typescript"] as const)("the %s code of a plan", (language) => {
    it.each(Object.entries(plans))("leaves the environment as a run of the plan %s does", async (_name, plan) => {
        const expected = snapshot(await runOfPlan(plan()));
        const { writer } = await runOfCode(plan(), language);
        expect(expected.records.length).toBeGreaterThan(0);
        expect(snapshot(writer)).toEqual(expected);
    });

    it("hands back the records of every card with their ids and values", async () => {
        const { writer, data } = await runOfCode(inquiries(), language);
        const customers = data.contact as Array<{ id: string; lastname: string }>;
        expect(customers).toHaveLength(2);
        expect(writer.records.get(customers[0]?.id ?? "")?.values.lastname).toBe(customers[0]?.lastname);
        expect(customers[0]?.lastname).toMatch(new RegExp(`^${data.prefix}`));
        expect(data.new_anfrage).toHaveLength(4);
    });

    it("gives every call its own run prefix unless it is told one, so parallel tests never meet", async () => {
        const { createTestData, api, data } = await runOfCode(inquiries(), language);
        const again = await createTestData(api.environmentUrl, "token");
        expect(again.runId).toMatch(/^[2-9A-HJ-NP-Z]{5}$/);
        expect(again.runId).not.toBe(data.runId);
        expect(again.prefix).toBe(`TDG-${again.runId}-`);
    });

    it("deletes what it created, children before parents", async () => {
        const { writer, data } = await runOfCode(inquiries(), language);
        expect(writer.records.size).toBeGreaterThan(0);
        await data.cleanup();
        expect(writer.records.size).toBe(0);
        expect(writer.associations).toEqual([]);
    });

    it("removes what it created when something fails, and reports why", async () => {
        const writer = createFakeDataverseWriter();
        const api = fakeWebApi(createFakeDataverseClient(), writer, tables);
        writer.failNext("product", "A plug-in refused the record.");
        await expect(load(generated(inquiries(), language).text, language, api.fetch)(api.environmentUrl, "token")).rejects.toThrow(
            /A plug-in refused the record/,
        );
        expect(writer.records.size).toBe(0);
    });

    it("names the prefix of the records that are left when the rollback fails too", async () => {
        const writer = createFakeDataverseWriter();
        const api = fakeWebApi(createFakeDataverseClient(), writer, tables);
        writer.failNext("product", "A plug-in refused the record.");
        writer.failNext("contact", "The record is locked.", "delete");
        await expect(load(generated(inquiries(), language).text, language, api.fetch)(api.environmentUrl, "token", "ABCDE")).rejects.toThrow(
            /A plug-in refused the record[\s\S]*rollback failed too[\s\S]*TDG-ABCDE-/,
        );
    });

    it("stops before it creates anything when an existing record is missing", async () => {
        const writer = createFakeDataverseWriter();
        const api = fakeWebApi(createFakeDataverseClient(), writer, tables);
        const missing = ok(setExistingFilter(wonQuotes(), "n1", column("pricelevel", "name"), "Gibt es nicht"));
        await expect(load(generated(missing, language).text, language, api.fetch)(api.environmentUrl, "token")).rejects.toThrow(/Gibt es nicht/);
        expect(writer.requests).toEqual([]);
    });

    it("sends the token of the caller with every request and nothing else of the caller", async () => {
        const { api } = await runOfCode(wonQuotes(), language);
        expect(api.requests.length).toBeGreaterThan(0);
        expect(api.requests.every((r) => r.headers.Authorization === "Bearer token")).toBe(true);
    });
});

describe("the names of cards", () => {
    it("are never a word the generated code or one of the languages uses", () => {
        for (const word of RESERVED) {
            const [name] = variableNames([{ id: "n1", table: word, alias: null }]).values();
            expect(name).not.toBe(word);
        }
    });

    it("are identifiers made from the alias or the table, numbered when taken", () => {
        const names = variableNames([
            { id: "n1", table: "contact", alias: null },
            { id: "n2", table: "contact", alias: null },
            { id: "n3", table: "contact", alias: "Vermittler (extern)" },
            { id: "n4", table: "contact", alias: "123 Kunden" },
        ]);
        expect([...names.values()]).toEqual(["contact", "contact2", "vermittlerExtern", "_123Kunden"]);
    });
});

describe("the files", () => {
    it("are named after the plan, with the extension of the language", () => {
        const name = (language: CodeLanguage) => generated(inquiries(), language, "Kunden & Anfragen").fileName;
        expect([name("javascript"), name("typescript"), name("csharp")]).toEqual(["kunden-anfragen.mjs", "kunden-anfragen.ts", "KundenAnfragenData.cs"]);
    });

    it("are valid modules for Node", () => {
        const dir = mkdtempSync(join(tmpdir(), "tdg-code-"));
        try {
            writeFileSync(join(dir, "plan.mjs"), generated(messages(), "javascript").text);
            execFileSync(process.execPath, ["--check", join(dir, "plan.mjs")]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("pass the strict TypeScript compiler", () => {
        const file = "plan.ts";
        const options: ts.CompilerOptions = {
            strict: true,
            noEmit: true,
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            lib: ["lib.es2023.d.ts", "lib.dom.d.ts"],
            types: [],
        };
        const host = ts.createCompilerHost(options);
        const text = generated(messages(), "typescript").text;
        const read = host.getSourceFile.bind(host);
        host.getSourceFile = (name, languageVersion) => (name === file ? ts.createSourceFile(name, text, languageVersion) : read(name, languageVersion));
        const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
        expect(diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))).toEqual([]);
    });

    const dotnet = (() => {
        try {
            execFileSync("dotnet", ["--version"], { stdio: "ignore" });
            return true;
        } catch {
            return false;
        }
    })();
    it.skipIf(!dotnet)(
        "compile as C# for .NET 8",
        () => {
            const dir = mkdtempSync(join(tmpdir(), "tdg-cs-"));
            try {
                writeFileSync(
                    join(dir, "Check.csproj"),
                    '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework><Nullable>enable</Nullable><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>',
                );
                // Plans with names that are also names of the helper types must compile too.
                const files = { inquiries: "Test data", wonQuotes: "Row", messages: "Dataverse", links: "Task" } as const;
                for (const [plan, name] of Object.entries(files))
                    writeFileSync(join(dir, `${plan}.cs`), generated(plans[plan as keyof typeof files](), "csharp", name).text);
                execFileSync("dotnet", ["build", "--nologo", "-v", "q"], { cwd: dir, stdio: "pipe" });
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        },
        180_000,
    );
});

describe("what a developer reads", () => {
    const golden = (name: string) => `../golden/code-export/${name}`;
    it("in JavaScript", async () => {
        await expect(generated(inquiries(), "javascript", "Kundenszenario").text).toMatchFileSnapshot(golden("Kundenszenario.mjs"));
    });
    it("in TypeScript", async () => {
        await expect(generated(inquiries(), "typescript", "Kundenszenario").text).toMatchFileSnapshot(golden("Kundenszenario.ts.txt"));
    });
    it("in C#", async () => {
        await expect(generated(inquiries(), "csharp", "Kundenszenario").text).toMatchFileSnapshot(golden("Kundenszenario.cs"));
    });
    it("with an existing record, a message that needs the name, and special characters", async () => {
        await expect(generated(wonQuotes(), "typescript", "Angebote").text).toMatchFileSnapshot(golden("Angebote.ts.txt"));
        await expect(generated(messages(), "typescript", "Nachrichten").text).toMatchFileSnapshot(golden("Nachrichten.ts.txt"));
    });
});
