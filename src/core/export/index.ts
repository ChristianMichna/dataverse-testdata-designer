/** A plan as code in another language, for end-to-end tests and scripts: `exportCode` returns the text, to paste into a file of the test project. */
import type { TableDetail } from "../metadata";
import type { Scenario } from "../plan";
import { csharpCode } from "./csharp";
import { javascriptCode } from "./javascript";
import { buildModel } from "./model";

export { NotRunnableError } from "./model";

export const CODE_LANGUAGES = ["javascript", "typescript", "csharp"] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

/** The words of a name, for the class name; "testdata" when it has none. */
function wordsOf(name: string): string[] {
    const words = name.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
    return words.length > 0 ? words : ["testdata"];
}

const pascal = (name: string) => {
    const joined = wordsOf(name)
        .map((w) => (w[0]?.toUpperCase() ?? "") + w.slice(1))
        .join("");
    return /^\p{N}/u.test(joined) ? `_${joined}` : joined;
};

/** The plan as code in the language: the text to paste into a file of a test project. */
export function exportCode(
    plan: { name: string; scenario: Scenario; tables: Readonly<Record<string, TableDetail>> },
    options: { language: CodeLanguage; seed: number; now: Date },
): string {
    const model = buildModel(plan.scenario, plan.tables, options);
    const date = options.now.toISOString().slice(0, 10);
    switch (options.language) {
        case "javascript":
            return javascriptCode(plan.name, model, { typed: false, date });
        case "typescript":
            return javascriptCode(plan.name, model, { typed: true, date });
        case "csharp":
            // The suffix keeps the class apart from the names its helper types have (a plan called "Test data" or "Row" would clash).
            return csharpCode(plan.name, `${pascal(plan.name)}Data`, model, date);
    }
}
