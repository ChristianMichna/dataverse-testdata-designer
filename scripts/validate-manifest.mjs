// Runs pptb-validate and fails on every error except an unreachable readmeUrl: the README is not reachable while the repository is private.
import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["pptb-validate"], { encoding: "utf8", shell: process.platform === "win32" });
const output = `${result.stdout}${result.stderr}`;
process.stdout.write(output);

const errors = output.split("\n").filter((line) => line.includes("❌"));
const blocking = errors.filter((line) => !line.includes("readmeUrl is not accessible"));
if (blocking.length || (result.status !== 0 && errors.length === 0)) process.exit(1);
