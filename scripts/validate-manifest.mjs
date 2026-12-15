// Runs pptb-validate and fails on every error except an unreachable readmeUrl on a branch build:
// the README URL points at main, so it only resolves once the README has been merged there.
import { spawnSync } from "node:child_process";

const allowUnreachableReadme = process.argv.includes("--allow-unreachable-readme");
const result = spawnSync("npx", ["pptb-validate"], { encoding: "utf8", shell: process.platform === "win32" });
const output = `${result.stdout}${result.stderr}`;
process.stdout.write(output);

const errors = output.split("\n").filter((line) => line.includes("❌"));
const blocking = errors.filter((line) => !(allowUnreachableReadme && line.includes("readmeUrl is not accessible")));
if (blocking.length || (result.status !== 0 && errors.length === 0)) process.exit(1);
