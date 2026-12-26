import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = join(import.meta.dirname, "..", "..", "scripts", "marketplace.mjs");
const KEY = "aLongKeyNobodyCanGuess0123456789";
const temporaryFolders: string[] = [];

interface Registry {
    tools: { id: string; name: string; version: string; downloadUrl: string; authors: string[]; status: string }[];
}

function temporaryFolder(): string {
    const folder = mkdtempSync(join(tmpdir(), "marketplace-"));
    temporaryFolders.push(folder);
    return folder;
}

afterEach(() => {
    for (const folder of temporaryFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): string {
    // Inside a git hook, variables such as GIT_DIR point at the repository of this project.
    const outside = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
    const result = spawnSync(command, args, { cwd, env: { ...outside, ...env }, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
}

function commit(root: string, date: string): void {
    const identity = ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", "-c", "commit.gpgsign=false"];
    run("git", [...identity, "commit", "--quiet", "--allow-empty", "--no-verify", "-m", "change"], root, { GIT_COMMITTER_DATE: date });
}

/** A tiny built tool in a git repository: what a build leaves behind, as far as the marketplace needs it. */
function builtTool(version = "0.1.0"): string {
    const root = temporaryFolder();
    const manifest = {
        name: "demo-tool",
        version,
        displayName: "Demo Tool",
        description: "A demo.",
        license: "MIT",
        contributors: [{ name: "Ada" }],
        files: ["dist", "pptb.config.json"],
    };
    writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
    writeFileSync(join(root, "pptb.config.json"), "{}");
    writeFileSync(join(root, "LICENSE"), "MIT");
    mkdirSync(join(root, "dist"));
    writeFileSync(join(root, "dist", "index.html"), "<html></html>");
    // Things that must never end up in the package.
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "secret.ts"), "export {}");
    writeFileSync(join(root, ".env.local"), "TOKEN=1");
    run("git", ["init", "--quiet"], root);
    commit(root, "2026-12-26T14:31:05Z");
    return root;
}

const publish = (root: string, key = KEY) => run(process.execPath, [script], root, { MARKETPLACE_KEY: key });

const readRegistry = (root: string) => JSON.parse(readFileSync(join(root, "marketplace", KEY, "registry.json"), "utf8")) as Registry;

/** The rule the ToolBox offers an update by: the first number that differs has to be higher. */
function isUpdate(version: string, installed: string): boolean {
    const [offered, current] = [version, installed].map((text) => text.split(".").map(Number)) as [number[], number[]];
    const differs = offered.findIndex((part, index) => part !== current[index]);
    return differs >= 0 && offered[differs]! > current[differs]!;
}

describe("Building the files of the private marketplace", () => {
    it("lists the tool with an archive the ToolBox can install, without anything else of the project", () => {
        const root = builtTool();

        publish(root);

        const [tool] = readRegistry(root).tools;
        expect(tool).toMatchObject({ id: "demo-tool", name: "Demo Tool", authors: ["Ada"], status: "active" });
        // The ToolBox resolves the address of the archive against the address of the registry.
        const archive = new URL(tool!.downloadUrl, `file://${root}/marketplace/${KEY}/registry.json`).pathname;
        const installed = temporaryFolder();
        run("tar", ["-xzf", archive, "-C", installed], root);
        expect(readdirSync(installed).sort()).toEqual(["LICENSE", "dist", "package.json", "pptb.config.json"]);
        expect(readFileSync(join(installed, "dist", "index.html"), "utf8")).toBe("<html></html>");
        expect(JSON.parse(readFileSync(join(installed, "package.json"), "utf8"))).toMatchObject({ name: "demo-tool", version: tool!.version });
    });

    it("gives every later commit a higher version, so the ToolBox offers the update, also after the version was raised by hand", () => {
        const root = builtTool();
        const versions = ["2026-12-26T14:31:06Z", "2026-12-26T23:59:59Z", "2027-01-01T00:00:00Z"].map((date) => {
            commit(root, date);
            publish(root);
            return readRegistry(root).tools[0]!.version;
        });
        writeFileSync(join(root, "package.json"), readFileSync(join(root, "package.json"), "utf8").replace("0.1.0", "0.2.0"));
        publish(root);
        versions.push(readRegistry(root).tools[0]!.version);

        for (const [index, version] of versions.slice(1).entries()) expect(isUpdate(version, versions[index]!)).toBe(true);
    });

    it("gives the same commit the same version, so building it again offers no update", () => {
        const root = builtTool();
        publish(root);
        const first = readRegistry(root);
        publish(root);

        expect(readRegistry(root)).toEqual(first);
    });

    it("serves only the newest archive", () => {
        const root = builtTool();
        publish(root);
        commit(root, "2026-12-27T08:00:00Z");
        publish(root);

        expect(readdirSync(join(root, "marketplace", KEY)).sort()).toEqual(["registry.json", readRegistry(root).tools[0]!.downloadUrl].sort());
    });

    it.each([
        ["no key", ""],
        ["a key the ToolBox would write into its logs", KEY.slice(1)],
        ["a key that changes the folder", `../../${KEY}`],
    ])("refuses %s, because everybody who knows the address can read the files", (_, key) => {
        expect(() => publish(builtTool(), key)).toThrow(/MARKETPLACE_KEY/);
    });

    it("refuses a version it cannot raise, because later commits would never be an update", () => {
        expect(() => publish(builtTool("0.2.0-beta"))).toThrow(/0\.2\.0-beta/);
    });

    it("refuses a tool that was not built", () => {
        const root = builtTool();
        rmSync(join(root, "dist"), { recursive: true });

        expect(() => publish(root)).toThrow(/npm run build/);
    });
});
