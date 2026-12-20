/** The names the cards go by in generated code: the alias or the table's logical name, as an identifier that nothing else in the file uses. */
import type { PlanNode } from "../plan";

const words = (list: string) => list.split(" ");

/** Names the generated plumbing uses in its own scope; a card never takes one. */
const PLUMBING = words("runId prefix cleanup all create find update post associate dataverse newRunId environmentUrl token");
/** Names the plan's own code uses: the record in a loop, the error of a rollback, the loop variables of a link, the helper object and the HttpClient of C#. */
const PLAN_CODE = words("row error a b i dv http data");
const JAVASCRIPT = words(
    "arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements " +
        "import in instanceof interface let new null package private protected public return static super switch this throw true try typeof undefined var void while with yield",
);
const CSHARP = words(
    "abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false " +
        "finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private " +
        "protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked " +
        "unsafe ushort using virtual void volatile while",
);
/** Every name a card cannot have in at least one of the languages. */
export const RESERVED: ReadonlySet<string> = new Set([...PLUMBING, ...PLAN_CODE, ...JAVASCRIPT, ...CSHARP]);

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
