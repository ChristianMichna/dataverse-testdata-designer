import { defineConfig } from "vite";

/**
 * The automated entry for AI agents: one CommonJS file (.cjs, because package.json says "type": "module") next to the window bundle, because PPTB loads
 * it in Node and reads `invokeHeadless` from its exports (see agents.headlessEntry in pptb.config.json).
 */
export default defineConfig({
    publicDir: false,
    build: {
        outDir: "dist",
        emptyOutDir: false,
        target: "node20",
        lib: { entry: "src/headless.ts", formats: ["cjs"], fileName: () => "headless.cjs" },
    },
});
