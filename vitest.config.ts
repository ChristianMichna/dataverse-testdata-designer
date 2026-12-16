import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        projects: [
            {
                test: {
                    name: "core",
                    include: [
                        "tests/integration/**/*.test.ts",
                        "tests/adapters/**/*.test.ts",
                        "tests/properties/**/*.test.ts",
                        "tests/contract/fake.contract.test.ts",
                        "tests/theme/**/*.test.ts",
                    ],
                    environment: "node",
                },
            },
            {
                extends: "./vite.config.ts",
                test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "jsdom", setupFiles: ["tests/support/uiSetup.ts"] },
            },
            {
                test: { name: "live", include: ["tests/contract/live.contract.test.ts"], environment: "node", testTimeout: 900000 },
            },
        ],
    },
});
