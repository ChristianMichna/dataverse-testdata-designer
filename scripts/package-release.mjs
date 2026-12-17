// Builds release/<name>-<version>.tar.gz from the built tool and rewrites registry.json for it.
// `--prerelease` prints true or false for the version in package.json (the release workflow uses it).
// `--check` only verifies that the committed registry.json lists the current version (used by the release workflow).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { format, resolveConfig } from "prettier";
import { createPackage, isPrerelease, readManifest, registryFor } from "./lib/release.mjs";

const root = process.cwd();
const manifest = readManifest(root);
const registry = registryFor(manifest);
const registryPath = join(root, "registry.json");

if (process.argv.includes("--prerelease")) {
    console.log(isPrerelease(manifest.version));
} else if (process.argv.includes("--check")) {
    if (!isDeepStrictEqual(/** @type {unknown} */ (JSON.parse(readFileSync(registryPath, "utf8"))), JSON.parse(JSON.stringify(registry)))) {
        console.error("registry.json does not match package.json. Run `npm run package` and commit registry.json.");
        process.exit(1);
    }
} else {
    const { archivePath } = createPackage({ root, outDir: join(root, "release") });
    const options = (await resolveConfig(registryPath)) ?? {};
    writeFileSync(registryPath, await format(JSON.stringify(registry), { ...options, parser: "json" }));
    console.log(`Wrote ${archivePath} and registry.json (version ${manifest.version}).`);
}
