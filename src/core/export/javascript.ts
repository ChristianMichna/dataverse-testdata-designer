/**
 * The plan as JavaScript or TypeScript: one file, no dependencies, Node 18+ (global fetch). The plan comes first as plain
 * calls, one block per card; the small helper that talks to the Web API follows below it. TypeScript differs from JavaScript only by its type annotations.
 */
import { RUN_ID_ALPHABET } from "../generate";
import { RUN_ID_LENGTH, runPrefix } from "../plan";
import type { ExportCard, ExportLink, ExportModel, Json, Step } from "./model";
import { partsOf, type Part } from "./tokens";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** Requests in flight at once, like the tool's own run: fast enough for test data and gentle on Dataverse's service protection limits. */
const PARALLEL = 4;
const INDENT = "    ";
const WIDTH = 120;

/** The expression for a token, inside a template literal; `row` is the record being worked on. */
function expression(part: Exclude<Part, { kind: "text" }>): string {
    switch (part.kind) {
        case "prefix":
            return "prefix";
        case "id":
            return "row.id";
        case "ref":
            return `${part.variable}[${String(part.index)}].id`;
        case "subject": {
            const value = access("row", part.column);
            return part.capped ? `String(${value}).slice(0, 200)` : value;
        }
    }
}

const access = (object: string, key: string) => (IDENTIFIER.test(key) ? `${object}.${key}` : `${object}[${JSON.stringify(key)}]`);

/** A string as a literal: plain, or a template literal when it holds tokens. */
function stringLiteral(text: string): string {
    const parts = partsOf(text);
    if (parts.every((p) => p.kind === "text")) return JSON.stringify(text);
    // A value that is one token is the expression itself.
    const [only] = parts;
    if (parts.length === 1 && only && only.kind === "subject") return expression(only);
    const escape = (s: string) => JSON.stringify(s).slice(1, -1).replaceAll('\\"', '"').replaceAll("`", "\\`").replaceAll("${", "\\${");
    return `\`${parts.map((p) => (p.kind === "text" ? escape(p.text) : `\${${expression(p)}}`)).join("")}\``;
}

/** A value as a literal: on one line when it fits, else one entry to a line. */
function literal(value: Json, indent: string): string {
    if (typeof value === "string") return stringLiteral(value);
    if (value === null || typeof value !== "object") return String(value);
    const entries = Array.isArray(value)
        ? value.map((v) => literal(v, indent + INDENT))
        : Object.entries(value).map(([key, v]) => `${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${literal(v, indent + INDENT)}`);
    const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
    if (entries.length === 0) return `${open}${close}`;
    const oneLine = `${open} ${entries.join(", ")} ${close}`;
    if (indent.length + oneLine.length <= WIDTH && !oneLine.includes("\n")) return Array.isArray(value) ? `${open}${entries.join(", ")}${close}` : oneLine;
    return `${open}\n${entries.map((e) => `${indent}${INDENT}${e},\n`).join("")}${indent}${close}`;
}

const idOf = (variable: string, index: string) => `${variable}[${index}].id`;

function stepCode(step: Step, indent: string): string {
    return step.kind === "update"
        ? `update(${JSON.stringify(step.entitySet)}, row.id, ${literal(step.values, indent)})`
        : `post(${stringLiteral(step.path)}, ${literal(step.body, indent)})`;
}

function cardCode(card: ExportCard): string {
    const rows = card.rows.map((row) => `${INDENT}${literal(row, INDENT)},\n`).join("");
    const create = `const ${card.variable} = await create(${JSON.stringify(card.entitySet)}, [\n${rows}]);\n`;
    const [only, ...more] = card.steps;
    if (!only) return create;
    if (more.length === 0) return `${create}await all(${card.variable}, (row) => ${stepCode(only, "")});\n`;
    const body = card.steps.map((s) => `${INDENT}await ${stepCode(s, INDENT)};\n`).join("");
    return `${create}await all(${card.variable}, async (row) => {\n${body}});\n`;
}

/** The end of a link as the records to go through; a card for an existing record stands for its first record only. */
const records = (end: ExportLink["from"]) => (end.existing ? `${end.variable}.slice(0, 1)` : end.variable);

function linkCode({ relationship, from, to, mode }: ExportLink): string {
    const call = (a: string, b: string) =>
        `await associate(${JSON.stringify(from.entitySet)}, ${a}, ${JSON.stringify(relationship)}, ${JSON.stringify(to.entitySet)}, ${b});`;
    if (mode === "all") return `for (const a of ${records(from)}) for (const b of ${records(to)}) ${call("a.id", "b.id")}\n`;
    // In turn: the records of `from` take the records of `to` one after the other.
    const target = to.existing ? idOf(to.variable, "0") : idOf(to.variable, `i % ${to.variable}.length`);
    return `for (const [i, a] of ${records(from)}.entries()) ${call("a.id", target)}\n`;
}

const indented = (code: string, by: string) =>
    code
        .split("\n")
        .map((line) => (line === "" ? line : by + line))
        .join("\n");

function header(name: string, model: ExportModel, date: string): string {
    const lines = [
        `Test data for "${name.replaceAll("*/", "* /")}": ${String(model.totalRecords)} records, made with Dataverse Testdata Designer on ${date}.`,
        "",
        "Usage (Node 18 or newer):",
        "    const data = await createTestData(process.env.DATAVERSE_URL, token);",
        "    data.<card>[0].id    // the ids and values of the records, per card",
        "    await data.cleanup(); // e.g. in afterAll",
        "",
        `Every record's name starts with ${runPrefix("<RunID>")}, new for every call, so parallel runs never meet. The values are fixed as of the export`,
        "(relative dates are resolved then) and the same every time. If a run is cut short, a bulk-delete job on that prefix removes what is left.",
        ...(model.createsInvoices
            ? ["Invoices that Dataverse creates for invoiced orders are not known to cleanup(); the bulk-delete job finds them by their prefix."]
            : []),
    ];
    return `/**\n${lines.map((l) => ` *${l === "" ? "" : ` ${l}`}`).join("\n")}\n */\n`;
}

/** The plumbing; `t` adds a type annotation in TypeScript and nothing in JavaScript. */
function plumbing(typed: boolean): string {
    const t = (annotation: string) => (typed ? annotation : "");
    return `${typed ? `type Row = { id: string; [column: string]: unknown };\ntype Body = Record<string, unknown>;\n\n` : ""}function newRunId()${t(": string")} {
${INDENT}const letters = ${JSON.stringify(RUN_ID_ALPHABET)};
${INDENT}return Array.from({ length: ${String(RUN_ID_LENGTH)} }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
}

function dataverse(environmentUrl${t(": string")}, token${t(": string")}) {
${INDENT}const api = \`\${environmentUrl}/api/data/v9.2/\`;
${INDENT}const created${t(": Array<[string, string]>")} = [];

${INDENT}async function send(method${t(": string")}, path${t(": string")}, body${t("?: Body")}) {
${INDENT}${INDENT}const response = await fetch(api + path, {
${INDENT}${INDENT}${INDENT}method,
${INDENT}${INDENT}${INDENT}headers: { Authorization: \`Bearer \${token}\`, Accept: "application/json", "Content-Type": "application/json" },
${INDENT}${INDENT}${INDENT}body: body && JSON.stringify(body),
${INDENT}${INDENT}});
${INDENT}${INDENT}if (!response.ok) throw new Error(\`\${method} \${path} failed: \${response.status} \${await response.text()}\`);
${INDENT}${INDENT}return response;
${INDENT}}

${INDENT}// ${String(PARALLEL)} requests at a time; the results keep the order of the items. A failure is thrown once the requests in flight are done.
${INDENT}async function all${t("<T, R>")}(items${t(": T[]")}, work${t(": (item: T) => Promise<R>")})${t(": Promise<R[]>")} {
${INDENT}${INDENT}const results${t(": R[]")} = [];
${INDENT}${INDENT}for (let i = 0; i < items.length; i += ${String(PARALLEL)}) {
${INDENT}${INDENT}${INDENT}for (const result of await Promise.allSettled(items.slice(i, i + ${String(PARALLEL)}).map(work))) {
${INDENT}${INDENT}${INDENT}${INDENT}if (result.status === "rejected") throw result.reason;
${INDENT}${INDENT}${INDENT}${INDENT}results.push(result.value);
${INDENT}${INDENT}${INDENT}}
${INDENT}${INDENT}}
${INDENT}${INDENT}return results;
${INDENT}}

${INDENT}// Creates the records and returns each with its id.
${INDENT}const create = (entitySet${t(": string")}, bodies${t(": Body[]")})${t(": Promise<Row[]>")} =>
${INDENT}${INDENT}all(bodies, async (body) => {
${INDENT}${INDENT}${INDENT}const entityId = (await send("POST", entitySet, body)).headers.get("OData-EntityId") ?? "";
${INDENT}${INDENT}${INDENT}const id = entityId.slice(entityId.lastIndexOf("(") + 1, -1);
${INDENT}${INDENT}${INDENT}created.push([entitySet, id]);
${INDENT}${INDENT}${INDENT}return { ...body, id };
${INDENT}${INDENT}});

${INDENT}// Looks up records that exist already; with fewer found than \`size\` they are used in turn.
${INDENT}async function find(url${t(": string")}, idColumn${t(": string")}, size${t(": number")})${t(": Promise<Row[]>")} {
${INDENT}${INDENT}const { value }${t(": { value: Body[] }")} = await (await send("GET", url)).json();
${INDENT}${INDENT}if (value.length === 0) throw new Error(\`No record found for \${decodeURIComponent(url)}\`);
${INDENT}${INDENT}return Array.from({ length: size }, (_, i) => ({ id: String(value[i % value.length]?.[idColumn]) }));
${INDENT}}

${INDENT}async function cleanup()${t(": Promise<void>")} {
${INDENT}${INDENT}const failures${t(": string[]")} = [];
${INDENT}${INDENT}for (const [entitySet, id] of created.splice(0).reverse()) {
${INDENT}${INDENT}${INDENT}await send("DELETE", \`\${entitySet}(\${id})\`).catch((error${t(": unknown")}) => failures.push(String(error)));
${INDENT}${INDENT}}
${INDENT}${INDENT}if (failures.length > 0) throw new Error(\`Cleanup left records behind:\\n\${failures.join("\\n")}\`);
${INDENT}}

${INDENT}return {
${INDENT}${INDENT}all,
${INDENT}${INDENT}create,
${INDENT}${INDENT}find,
${INDENT}${INDENT}cleanup,
${INDENT}${INDENT}update: (entitySet${t(": string")}, id${t(": string")}, values${t(": Body")}) => send("PATCH", \`\${entitySet}(\${id})\`, values),
${INDENT}${INDENT}post: (path${t(": string")}, body${t(": Body")}) => send("POST", path, body),
${INDENT}${INDENT}associate: (entitySet${t(": string")}, id${t(": string")}, relationship${t(": string")}, otherSet${t(": string")}, otherId${t(": string")}) =>
${INDENT}${INDENT}${INDENT}send("POST", \`\${entitySet}(\${id})/\${relationship}/$ref\`, { "@odata.id": \`\${api}\${otherSet}(\${otherId})\` }),
${INDENT}};
}
`;
}

export function javascriptCode(name: string, model: ExportModel, options: { typed: boolean; date: string }): string {
    const body = [
        ...model.existing.map((e) => `const ${e.variable} = await find(${JSON.stringify(e.url)}, ${JSON.stringify(e.idColumn)}, ${String(e.size)});\n`),
        ...model.cards.map(cardCode),
        ...(model.links.length > 0 ? [model.links.map(linkCode).join("")] : []),
    ].join("\n");
    const names = [...model.existing.map((e) => e.variable), ...model.cards.map((c) => c.variable)];
    const t = (annotation: string) => (options.typed ? annotation : "");
    const template = runPrefix("RUNID").replace("RUNID", "${runId}");
    const uses = ["all", "create", "find", "update", "post", "associate"].filter((fn) => new RegExp(`\\b${fn}\\(`).test(body));
    return `${header(name, model, options.date)}
export async function createTestData(environmentUrl${t(": string")}, token${t(": string")}, runId = newRunId()) {
${INDENT}const prefix = \`${template}\`;
${INDENT}const { ${[...uses, "cleanup"].join(", ")} } = dataverse(environmentUrl, token);

${INDENT}try {
${indented(body, INDENT.repeat(2))}
${INDENT}${INDENT}return { runId, prefix, cleanup, ${names.join(", ")} };
${INDENT}} catch (error) {
${INDENT}${INDENT}// The error to report is the original one.
${INDENT}${INDENT}await cleanup().catch(() => undefined);
${INDENT}${INDENT}throw error;
${INDENT}}
}

${plumbing(options.typed)}`;
}
