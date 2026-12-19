/** The names the cards go by in generated code: the alias or the table's logical name, as an identifier that nothing else in the file uses. */
import type { PlanNode } from "../plan";

/** Words the generated plumbing and the target languages use; a card never takes one. */
const RESERVED = new Set([
    // the plumbing of the files
    "runId",
    "prefix",
    "cleanup",
    "all",
    "create",
    "find",
    "update",
    "post",
    "associate",
    "dataverse",
    "newRunId",
    "environmentUrl",
    "token",
    "row",
    "error",
    "http",
    "dv",
    "data",
    "a",
    "b",
    "i",
    // JavaScript, TypeScript and C# keywords a table name could be (case, default, event, object, string, …)
    "abstract",
    "as",
    "async",
    "await",
    "base",
    "bool",
    "break",
    "case",
    "catch",
    "char",
    "class",
    "const",
    "continue",
    "decimal",
    "default",
    "delete",
    "do",
    "double",
    "else",
    "enum",
    "event",
    "export",
    "extends",
    "false",
    "finally",
    "float",
    "for",
    "foreach",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "int",
    "interface",
    "is",
    "let",
    "lock",
    "long",
    "namespace",
    "new",
    "null",
    "object",
    "out",
    "override",
    "package",
    "private",
    "protected",
    "public",
    "readonly",
    "ref",
    "return",
    "sealed",
    "short",
    "static",
    "string",
    "struct",
    "super",
    "switch",
    "this",
    "throw",
    "true",
    "try",
    "type",
    "typeof",
    "using",
    "var",
    "virtual",
    "void",
    "while",
    "with",
    "yield",
]);

/** `text` as a lower camel case identifier: letters and digits kept, anything else dropped; null when nothing is left. */
function identifier(text: string): string | null {
    const words = text.split(/[^\p{L}\p{N}_]+/u).filter((w) => w !== "");
    if (words.length === 0) return null;
    const joined = words.map((w, i) => (i === 0 ? w.slice(0, 1).toLowerCase() : w.slice(0, 1).toUpperCase()) + w.slice(1)).join("");
    return /^\p{N}/u.test(joined) ? `_${joined}` : joined;
}

/** A name for every card by node id, in the order of the plan; a name taken already gets 2, 3, … and a reserved one an underscore. */
export function variableNames(nodes: readonly Pick<PlanNode, "id" | "table" | "alias">[]): Map<string, string> {
    const taken = new Set<string>();
    return new Map(
        nodes.map((node) => {
            const base = identifier(node.alias ?? "") ?? identifier(node.table) ?? "card";
            const safe = RESERVED.has(base) ? `${base}_` : base;
            let name = safe;
            for (let n = 2; taken.has(name); n++) name = `${safe}${String(n)}`;
            taken.add(name);
            return [node.id, name] as const;
        }),
    );
}
