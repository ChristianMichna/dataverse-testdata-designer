/** Links in a new browser tab (npm run dev). */
import type { LinkOpener } from "../../core/ports";

export function createBrowserLinks(): LinkOpener {
    return {
        open(url) {
            window.open(url, "_blank", "noopener,noreferrer");
            return Promise.resolve();
        },
    };
}
