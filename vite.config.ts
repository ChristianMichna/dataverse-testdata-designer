import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * PPTB loads tools from local files inside a sandboxed iframe.
 * IIFE bundles avoid ES module loading issues there, and scripts must run after the DOM exists.
 */
function fixHtmlForPPTB(): Plugin {
    return {
        name: "fix-html-for-pptb",
        enforce: "post",
        apply: "build",
        transformIndexHtml(html) {
            html = html.replace(/\s*type="module"/g, "").replace(/\s*crossorigin/g, "");
            const scripts: string[] = [];
            html = html.replace(/(<script[^>]*src="[^"]*"[^>]*><\/script>)/g, (m) => {
                scripts.push(m);
                return "";
            });
            return scripts.length ? html.replace("</body>", `  ${scripts.join("\n  ")}\n</body>`) : html;
        },
    };
}

export default defineConfig(({ mode }) => ({
    plugins: [react(), fixHtmlForPPTB()],
    base: "./",
    build: {
        outDir: "dist",
        assetsDir: "assets",
        // The licences of React, the fonts and the rest ask for their text in every copy. The headless bundle uses nothing beyond these.
        license: { fileName: "third-party-licenses.md" },
        sourcemap: mode === "development",
        // PPTB loads one IIFE bundle without code splitting, so a single large chunk is expected.
        chunkSizeWarningLimit: 1500,
        rolldownOptions: {
            output: { format: "iife", codeSplitting: false },
        },
    },
}));
