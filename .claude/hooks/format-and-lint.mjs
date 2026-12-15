// PostToolUse: format the edited file and report lint errors back to Claude.
// Exit code 2 feeds stderr back so Claude fixes the problem in the same turn.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path;
if (!file || !existsSync(file) || /[\\/](node_modules|dist)[\\/]/.test(file)) process.exit(0);

const run = (cmd, args) => execFileSync(cmd, args, { stdio: "pipe", encoding: "utf8", shell: process.platform === "win32" });
const problems = [];

if (/\.(ts|tsx|js|mjs|json|css|md|html|ya?ml)$/.test(file)) {
    try {
        run("npx", ["prettier", "--write", "--ignore-unknown", "--log-level", "warn", file]);
    } catch (error) {
        problems.push(String(error.stdout || error.stderr || error.message));
    }
}
if (/\.(ts|tsx)$/.test(file)) {
    try {
        run("npx", ["eslint", "--fix", file]);
    } catch (error) {
        problems.push(String(error.stdout || error.stderr || error.message));
    }
}
if (/\.css$/.test(file) && /[\\/]src[\\/]/.test(file)) {
    try {
        run("npx", ["stylelint", "--fix", file]);
    } catch (error) {
        problems.push(String(error.stdout || error.stderr || error.message));
    }
}
if (problems.length) {
    console.error(`Fix these findings in ${file}:\n${problems.join("\n")}`);
    process.exit(2);
}
