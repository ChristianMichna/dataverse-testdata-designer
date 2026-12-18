/** Collection files in a plain browser (npm run dev): a download and a file picker. */
import type { FileStore } from "../../core/ports";

const CONTENT_TYPES: Record<string, string> = { svg: "image/svg+xml", mmd: "text/plain", txt: "text/plain" };

export function createBrowserFileStore(): FileStore {
    return {
        saveText(suggestedName, content) {
            const url = URL.createObjectURL(
                new Blob([content], { type: CONTENT_TYPES[/\.([a-z0-9]+)$/i.exec(suggestedName)?.[1]?.toLowerCase() ?? ""] ?? "application/json" }),
            );
            const link = Object.assign(document.createElement("a"), { href: url, download: suggestedName });
            link.click();
            // Revoking in the same tick can cancel the download in some browsers.
            setTimeout(() => URL.revokeObjectURL(url), 0);
            return Promise.resolve(suggestedName);
        },
        openText() {
            return new Promise((resolve, reject) => {
                const input = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
                input.addEventListener("change", () => {
                    const file = input.files?.[0];
                    if (file) file.text().then(resolve, reject);
                    else resolve(null);
                });
                input.addEventListener("cancel", () => resolve(null));
                input.click();
            });
        },
    };
}
