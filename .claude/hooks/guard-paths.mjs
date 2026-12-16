// PreToolUse: block edits to files that must not be changed by hand.
// Exit code 2 blocks the tool call and shows stderr to Claude.
import { readFileSync } from "node:fs";
import { relative } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
if (!file) process.exit(0);

const rel = relative(input.cwd ?? process.cwd(), file).replaceAll("\\", "/");
const rules = [
    [/^\.env(\..*)?$/, "Secrets files are off limits."],
    [/(^|\/)package-lock\.json$/, "Change dependencies with npm, not by editing the lockfile."],
    [/^skills-lock\.json$/, "Change skills with `npx skills add/remove`, not by editing the lockfile."],
    [/^dist\//, "dist/ is build output. Change src/ and run the build."],
    [/^\.git\//, "Never edit .git internals."],
    [
        /^\.claude\/skills\/(impeccable|intake-policy-review|modern-web-guidance|pptb-tool-dev|tool-verification)\//,
        "Third-party skills are restored from skills-lock.json. Do not edit them.",
    ],
];
for (const [pattern, reason] of rules) {
    if (pattern.test(rel)) {
        console.error(`Blocked edit of ${rel}: ${reason}`);
        process.exit(2);
    }
}
