import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { archiveName, createPackage, isPrerelease, registryFor, releaseTag } from "../../scripts/lib/release.mjs";

const repoRoot = join(import.meta.dirname, "..", "..");
const temporaryFolders: string[] = [];

function temporaryFolder(): string {
    const folder = mkdtempSync(join(tmpdir(), "tdg-release-"));
    temporaryFolders.push(folder);
    return folder;
}

afterEach(() => {
    for (const folder of temporaryFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A tiny built tool: what `npm run build` leaves behind, as far as the package needs it. */
function fakeBuiltTool(version: string): string {
    const root = temporaryFolder();
    const manifest = {
        name: "demo-tool",
        version,
        displayName: "Demo Tool",
        description: "A demo.",
        license: "MIT",
        contributors: [{ name: "Ada" }],
        configurations: { repository: "https://github.com/acme/demo-tool" },
    };
    writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
    writeFileSync(join(root, "pptb.config.json"), "{}");
    writeFileSync(join(root, "LICENSE"), "MIT");
    mkdirSync(join(root, "dist", "assets"), { recursive: true });
    writeFileSync(join(root, "dist", "index.html"), "<html></html>");
    writeFileSync(join(root, "dist", "assets", "app.js"), "console.log(1)");
    // Things that must never end up in the package.
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "secret.ts"), "export {}");
    writeFileSync(join(root, ".env.local"), "TOKEN=1");
    return root;
}

function extract(archive: string): string {
    const target = temporaryFolder();
    const result = spawnSync("tar", ["-xzf", archive, "-C", target]);
    expect(result.status, result.stderr.toString()).toBe(0);
    return target;
}

describe("Packaging the tool for a private marketplace", () => {
    it("builds an archive the ToolBox can install: package.json and dist/index.html at the archive root, nothing else of the project", () => {
        const root = fakeBuiltTool("0.2.0");
        const outDir = join(temporaryFolder(), "release");

        const { archivePath } = createPackage({ root, outDir });

        expect(archivePath).toBe(join(outDir, "demo-tool-0.2.0.tar.gz"));
        const installed = extract(archivePath);
        const files = spawnSync("tar", ["-tzf", archivePath]).stdout.toString().split("\n").filter(Boolean);
        expect(JSON.parse(readFileSync(join(installed, "package.json"), "utf8"))).toMatchObject({ name: "demo-tool", version: "0.2.0" });
        expect(readFileSync(join(installed, "dist", "index.html"), "utf8")).toBe("<html></html>");
        expect(readFileSync(join(installed, "dist", "assets", "app.js"), "utf8")).toBe("console.log(1)");
        expect(files.some((file) => file.includes("secret") || file.includes(".env") || file.includes("src/"))).toBe(false);
    });

    it("refuses to package a project without the ToolBox config, which would silently drop the AI contract", () => {
        const root = fakeBuiltTool("0.2.0");
        rmSync(join(root, "pptb.config.json"));

        expect(() => createPackage({ root, outDir: join(root, "release") })).toThrow(/pptb\.config\.json/);
    });

    it("refuses to package a tool that was not built", () => {
        const root = fakeBuiltTool("0.2.0");
        rmSync(join(root, "dist"), { recursive: true });

        expect(() => createPackage({ root, outDir: join(root, "release") })).toThrow(/npm run build/);
    });

    it("lists the archive in a registry that points at the matching GitHub release asset", () => {
        const manifest = JSON.parse(readFileSync(join(fakeBuiltTool("0.2.0"), "package.json"), "utf8")) as Parameters<typeof registryFor>[0];

        const { tools } = registryFor(manifest);

        expect(tools).toHaveLength(1);
        expect(tools[0]).toMatchObject({
            id: "demo-tool",
            name: "Demo Tool",
            version: "0.2.0",
            authors: ["Ada"],
            status: "active",
            downloadUrl: `https://github.com/acme/demo-tool/releases/download/${releaseTag("0.2.0")}/${archiveName(manifest)}`,
        });
    });

    it.each([
        ["0.1.0", true],
        ["0.9.3", true],
        ["1.0.0-beta.1", true],
        ["1.0.0", false],
        ["2.3.4", false],
    ])("version %s is a pre-release: %s", (version, expected) => {
        expect(isPrerelease(version)).toBe(expected);
    });
});

describe("The registry file in the repository", () => {
    it("lists exactly the version in package.json, so a team installing from it gets what was released", () => {
        const manifest = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as Parameters<typeof registryFor>[0];
        const committed: unknown = JSON.parse(readFileSync(join(repoRoot, "registry.json"), "utf8"));

        expect(committed).toEqual(registryFor(manifest));
    });
});
