/** Collection files in a plain browser (npm run dev): a download and a file picker. */
import type { FileStore } from "../../core/ports";

export function createBrowserFileStore(): FileStore {
    return {
        saveText(suggestedName, content) {
            const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
            const link = Object.assign(document.createElement("a"), { href: url, download: suggestedName });
            link.click();
            URL.revokeObjectURL(url);
            return Promise.resolve(suggestedName);
        },
        openText() {
            return new Promise((resolve) => {
                const input = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
                input.addEventListener("change", () => {
                    const file = input.files?.[0];
                    if (file) void file.text().then(resolve);
                    else resolve(null);
                });
                input.addEventListener("cancel", () => resolve(null));
                input.click();
            });
        },
    };
}
