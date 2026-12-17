// Packaging for a private ToolBox marketplace: the archive the ToolBox installs and the registry file that lists it.
// Kept free of side effects so tests can run it against a fixture folder; scripts/package-release.mjs is the command line.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * @typedef {object} ToolManifest
 * @property {string} name
 * @property {string} version
 * @property {string} displayName
 * @property {string} description
 * @property {string} [license]
 * @property {{ name: string }[]} [contributors]
 * @property {{ repository: string, website?: string }} configurations
 * @property {Record<string, unknown>} [features]
 */

/** What the ToolBox needs in the archive root. Everything else of the project stays out. */
const REQUIRED = ["package.json", "pptb.config.json", "dist"];
const OPTIONAL = ["LICENSE", "README.md"];

/**
 * @param {string} root
 * @returns {ToolManifest}
 */
export function readManifest(root) {
    const parsed = /** @type {unknown} */ (JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
    return /** @type {ToolManifest} */ (parsed);
}

/** @param {string} version */
export const releaseTag = (version) => `v${version}`;

/**
 * A version below 1.0.0, or one with a suffix such as 1.0.0-beta.1, is announced as pre-release.
 * @param {string} version
 */
export const isPrerelease = (version) => version.startsWith("0.") || version.includes("-");

/** @param {ToolManifest} manifest */
export const archiveName = (manifest) => `${manifest.name}-${manifest.version}.tar.gz`;

/**
 * The registry the ToolBox reads as a private marketplace source. The download URL is the asset of the GitHub release
 * with the matching tag, which the release workflow creates.
 * @param {ToolManifest} manifest
 */
export function registryFor(manifest) {
    const repository = manifest.configurations.repository.replace(/\/$/, "");
    return {
        tools: [
            {
                id: manifest.name,
                name: manifest.displayName,
                description: manifest.description,
                authors: (manifest.contributors ?? []).map((contributor) => contributor.name),
                version: manifest.version,
                downloadUrl: `${repository}/releases/download/${releaseTag(manifest.version)}/${archiveName(manifest)}`,
                repository,
                website: manifest.configurations.website ?? repository,
                license: manifest.license,
                features: manifest.features,
                status: "active",
            },
        ],
    };
}

/**
 * Packs the built tool as <name>-<version>.tar.gz into outDir.
 * @param {{ root: string, outDir: string }} options
 * @returns {{ archivePath: string }}
 */
export function createPackage({ root, outDir }) {
    if (!existsSync(join(root, "dist", "index.html"))) throw new Error("dist/index.html is missing. Run `npm run build` first.");
    for (const entry of REQUIRED) {
        if (!existsSync(join(root, entry))) throw new Error(`${entry} is missing; the package would not work in the ToolBox.`);
    }
    const manifest = readManifest(root);

    const staging = mkdtempSync(join(tmpdir(), "tdg-package-"));
    try {
        for (const entry of [...REQUIRED, ...OPTIONAL]) {
            if (existsSync(join(root, entry))) cpSync(join(root, entry), join(staging, entry), { recursive: true });
        }
        mkdirSync(outDir, { recursive: true });
        const archivePath = join(outDir, archiveName(manifest));
        const result = spawnSync("tar", ["-czf", archivePath, "-C", staging, "."], { encoding: "utf8" });
        if (result.status !== 0) throw new Error(`tar failed: ${result.stderr || result.error?.message || "unknown error"}`);
        return { archivePath };
    } finally {
        rmSync(staging, { recursive: true, force: true });
    }
}
