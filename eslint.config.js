// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import boundaries from "eslint-plugin-boundaries";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * One layer rule of the architecture: elements of `from` may only import the listed types.
 * @param {string} from
 * @param {string[]} to
 */
const layer = (from, to) => ({ from: { element: { type: from } }, allow: { to: { element: { types: to } } } });

export default defineConfig(
    { ignores: ["dist", "node_modules", ".claude", ".agents", "coverage", "reports", "tests/golden"] },
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    {
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
            globals: { ...globals.browser },
        },
        rules: {
            "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
            "@typescript-eslint/no-confusing-void-expression": "off",
        },
    },
    {
        files: ["src/**/*.{ts,tsx}"],
        plugins: { boundaries, "react-hooks": /** @type {any} */ (reactHooks) },
        settings: {
            // src/main.tsx and src/headless.ts are the composition roots (window and automated run) and belong to no layer, so it may import all of them.
            "boundaries/elements": [
                { type: "core", pattern: "src/core/**" },
                { type: "app", pattern: "src/app/**" },
                { type: "ui", pattern: "src/ui/**" },
                { type: "adapters", pattern: "src/adapters/**" },
            ],
            "import/resolver": { typescript: true },
        },
        rules: {
            ...reactHooks.configs.recommended.rules,
            // The layer rules from the architecture: the core stays pure.
            "boundaries/dependencies": [
                "error",
                {
                    default: "disallow",
                    policies: [
                        layer("core", ["core"]),
                        layer("adapters", ["core", "adapters"]),
                        layer("app", ["core", "app"]),
                        layer("ui", ["core", "app", "ui"]),
                    ],
                },
            ],
            // The core never touches the host, the DOM or the network.
            "no-restricted-globals": ["error", "window", "document", "fetch", "localStorage", "toolboxAPI", "dataverseAPI"],
        },
    },
    {
        files: ["src/adapters/**", "src/ui/**", "src/app/**", "src/main.tsx", "src/headless.ts"],
        rules: { "no-restricted-globals": "off" },
    },
    {
        files: ["tests/**", "scripts/**", "*.config.{js,ts}"],
        languageOptions: { globals: { ...globals.node } },
        rules: { "@typescript-eslint/no-non-null-assertion": "off" },
    },
    {
        // The cloud PPTB driver talks to Electron and Playwright dependencies that live outside this repository, so it has no types to check.
        files: ["scripts/cloud-pptb/**"],
        extends: [tseslint.configs.disableTypeChecked],
        rules: { "@typescript-eslint/ban-ts-comment": "off" },
    },
);
