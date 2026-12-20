/**
 * The plan as JavaScript or TypeScript: one file, no dependencies, Node 18+ (global fetch). The plan comes first as plain
 * calls, one block per card; the small helper that talks to the Web API follows below it. TypeScript differs from JavaScript only by its type annotations.
 */
import { RUN_ID_ALPHABET } from "../generate";
import { RUN_ID_LENGTH, runPrefix } from "../plan";
import { headerLines, INDENT, indented, PARALLEL, WIDTH } from "./layout";
import type { ExportCard, ExportLink, ExportModel, Json, Step } from "./model";
import { partsOf, type Part } from "./tokens";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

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
function literal(value: Json, indent: string, lead = 0): string {
    if (typeof value === "string") return stringLiteral(value);
    if (value === null || typeof value !== "object") return String(value);
    const entries = Array.isArray(value)
        ? value.map((v) => literal(v, indent + INDENT))
        : Object.entries(value).map(([key, v]) => `${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${literal(v, indent + INDENT)}`);
    const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
    if (entries.length === 0) return `${open}${close}`;
    const oneLine = `${open} ${entries.join(", ")} ${close}`;
    if (lead + indent.length + oneLine.length <= WIDTH && !oneLine.includes("\n"))
        return Array.isArray(value) ? `${open}${entries.join(", ")}${close}` : oneLine;
    return `${open}\n${entries.map((e) => `${indent}${INDENT}${e},\n`).join("")}${indent}${close}`;
}

const idOf = (variable: string, index: string) => `${variable}[${index}].id`;

/** One request of a card's status steps; `before` is the text on the same line ahead of it, which the line's width has to leave room for. */
function stepCode(step: Step, indent: string, before: string): string {
    const call = step.kind === "update" ? `update(${JSON.stringify(step.entitySet)}, row.id, ` : `post(${stringLiteral(step.path)}, `;
    const argument = step.kind === "update" ? step.values : step.body;
    return `${call}${literal(argument, indent, indent.length + before.length + call.length)})`;
}

function cardCode(card: ExportCard): string {
    const rows = card.rows.map((row) => `${INDENT}${literal(row, INDENT)},\n`).join("");
    const create = `const ${card.variable} = await create(${JSON.stringify(card.entitySet)}, [\n${rows}]);\n`;
    const [only, ...more] = card.steps;
    if (!only) return create;
    if (more.length === 0) {
        const before = `await all(${card.variable}, (row) => `;
        return `${create}${before}${stepCode(only, "", before)});\n`;
    }
    const body = card.steps.map((s) => `${INDENT}await ${stepCode(s, INDENT, "await ")};\n`).join("");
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

function header(name: string, model: ExportModel, date: string): string {
    const usage = [
        "Usage (Node 18 or newer):",
        '    const data = await createTestData("https://<org>.crm4.dynamics.com", token);',
        "    data.<card>[0].id     // the ids and values of the records, per card",
        "    await data.cleanup(); // e.g. in afterAll",
    ];
    const lines = headerLines(name, model, date, usage, "cleanup()");
    return `/**\n${lines.map((l) => ` *${l === "" ? "" : ` ${l}`}`).join("\n")}\n */\n`;
}

/** The helper at the bottom of the file; `ts` adds a type annotation in TypeScript and nothing in JavaScript. */
function plumbing(typed: boolean): string {
    const ts = (annotation: string) => (typed ? annotation : "");
    return `${typed ? "type Row = { id: string; [column: string]: unknown };\ntype Body = Record<string, unknown>;\n\n" : ""}function newRunId()${ts(": string")} {
    const letters = ${JSON.stringify(RUN_ID_ALPHABET)};
    return Array.from({ length: ${String(RUN_ID_LENGTH)} }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
}

function dataverse(environmentUrl${ts(": string")}, token${ts(": string")}) {
    const api = \`\${environmentUrl.replace(/\\/$/, "")}/api/data/v9.2/\`;
    const created${ts(": Array<[string, string]>")} = [];

    async function send(method${ts(": string")}, path${ts(": string")}, body${ts("?: Body")}) {
        const response = await fetch(api + path, {
            method,
            headers: { Authorization: \`Bearer \${token}\`, Accept: "application/json", "Content-Type": "application/json" },
            body: body && JSON.stringify(body),
        });
        if (!response.ok) throw new Error(\`\${method} \${path} failed: \${response.status} \${await response.text()}\`);
        return response;
    }

    // ${String(PARALLEL)} requests at a time; the results keep the order of the items. A failure is thrown once the requests in flight are done.
    async function all${ts("<T, R>")}(items${ts(": T[]")}, work${ts(": (item: T) => Promise<R>")})${ts(": Promise<R[]>")} {
        const results${ts(": R[]")} = [];
        for (let i = 0; i < items.length; i += ${String(PARALLEL)}) {
            for (const result of await Promise.allSettled(items.slice(i, i + ${String(PARALLEL)}).map(work))) {
                if (result.status === "rejected") throw result.reason;
                results.push(result.value);
            }
        }
        return results;
    }

    // Creates the records and returns each with its id.
    const create = (entitySet${ts(": string")}, bodies${ts(": Body[]")})${ts(": Promise<Row[]>")} =>
        all(bodies, async (body) => {
            const entityId = (await send("POST", entitySet, body)).headers.get("OData-EntityId");
            if (!entityId) throw new Error(\`The answer to creating a record in \${entitySet} has no OData-EntityId header.\`);
            const id = entityId.slice(entityId.lastIndexOf("(") + 1, -1);
            created.push([entitySet, id]);
            return { ...body, id };
        });

    // Looks up records that exist already; with fewer found than \`size\` they are used in turn.
    async function find(url${ts(": string")}, idColumn${ts(": string")}, size${ts(": number")})${ts(": Promise<Row[]>")} {
        const { value }${ts(": { value: Body[] }")} = await (await send("GET", url)).json();
        if (value.length === 0) throw new Error(\`No record found for \${decodeURIComponent(url)}\`);
        return Array.from({ length: size }, (_, i) => ({ id: String(value[i % value.length]?.[idColumn]) }));
    }

    async function cleanup()${ts(": Promise<void>")} {
        const failures${ts(": string[]")} = [];
        for (const [entitySet, id] of created.splice(0).reverse()) {
            await send("DELETE", \`\${entitySet}(\${id})\`).catch((error${ts(": unknown")}) => failures.push(String(error)));
        }
        if (failures.length > 0) throw new Error(\`Cleanup left records behind:\\n\${failures.join("\\n")}\`);
    }

    return {
        all,
        create,
        find,
        cleanup,
        update: (entitySet${ts(": string")}, id${ts(": string")}, values${ts(": Body")}) => send("PATCH", \`\${entitySet}(\${id})\`, values),
        post: (path${ts(": string")}, body${ts(": Body")}) => send("POST", path, body),
        associate: (entitySet${ts(": string")}, id${ts(": string")}, relationship${ts(": string")}, otherSet${ts(": string")}, otherId${ts(": string")}) =>
            send("POST", \`\${entitySet}(\${id})/\${relationship}/$ref\`, { "@odata.id": \`\${api}\${otherSet}(\${otherId})\` }),
    };
}
`;
}

/** The helpers the plan's code calls, so the file takes out only those. */
function helpersUsed(model: ExportModel): string[] {
    const calls = new Set(["cleanup"]);
    if (model.existing.length > 0) calls.add("find");
    if (model.cards.length > 0) calls.add("create");
    if (model.links.length > 0) calls.add("associate");
    for (const { steps } of model.cards) {
        if (steps.length > 0) calls.add("all");
        for (const step of steps) calls.add(step.kind);
    }
    return ["all", "create", "find", "update", "post", "associate", "cleanup"].filter((name) => calls.has(name));
}

export function javascriptCode(name: string, model: ExportModel, options: { typed: boolean; date: string }): string {
    const body = [
        ...model.existing.map((e) => `const ${e.variable} = await find(${JSON.stringify(e.url)}, ${JSON.stringify(e.idColumn)}, ${String(e.size)});\n`),
        ...model.cards.map(cardCode),
        ...(model.links.length > 0 ? [model.links.map(linkCode).join("")] : []),
    ].join("\n");
    const names = [...model.existing.map((e) => e.variable), ...model.cards.map((c) => c.variable)];
    const ts = (annotation: string) => (options.typed ? annotation : "");
    const template = runPrefix("RUNID").replace("RUNID", "${runId}");
    return `${header(name, model, options.date)}
export async function createTestData(environmentUrl${ts(": string")}, token${ts(": string")}, runId = newRunId()) {
    const prefix = \`${template}\`;
    const { ${helpersUsed(model).join(", ")} } = dataverse(environmentUrl, token);

    try {
${indented(body, INDENT.repeat(2))}
        return { runId, prefix, cleanup, ${names.join(", ")} };
    } catch (error) {
        // The error to report is the original one; if the rollback fails too, the message says which records to look for.
        await cleanup().catch(() => {
            throw new Error(\`\${String(error)}\\nThe rollback failed too: delete the records whose names start with \${prefix}\`);
        });
        throw error;
    }
}

${plumbing(options.typed)}`;
}
