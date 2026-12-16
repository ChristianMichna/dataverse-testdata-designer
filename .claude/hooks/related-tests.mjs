// Stop: before Claude ends a turn, type-check and run the tests related to changed files.
// Exit code 2 keeps Claude working on the failures. stop_hook_active prevents endless loops.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8"));
if (input.stop_hook_active) process.exit(0);

const run = (cmd, args) => execFileSync(cmd, args, { stdio: "pipe", encoding: "utf8", shell: process.platform === "win32" });
let changed = [];
try {
    const tracked = run("git", ["diff", "--name-only", "HEAD"]);
    const untracked = run("git", ["ls-files", "--others", "--exclude-standard"]);
    changed = `${tracked}\n${untracked}`
        .split("\n")
        .map((f) => f.trim())
        .filter((f) => /^(src|tests)\/.*\.(ts|tsx|css)$/.test(f));
} catch {
    process.exit(0);
}
if (!changed.length) process.exit(0);

try {
    run("npx", ["tsc", "-p", "tsconfig.json"]);
} catch (error) {
    console.error(`Type errors:\n${String(error.stdout || error.stderr)}`);
    process.exit(2);
}
try {
    run("npx", ["vitest", "related", "--run", "--project", "core", "--project", "ui", "--passWithNoTests", ...changed]);
} catch (error) {
    console.error(`Related tests fail:\n${String(error.stdout || error.stderr).slice(-6000)}`);
    process.exit(2);
}
