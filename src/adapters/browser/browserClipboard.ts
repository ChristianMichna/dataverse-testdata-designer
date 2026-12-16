/** The clipboard in a plain browser (npm run dev). */
import type { Clipboard } from "../../core/ports";

export function createBrowserClipboard(): Clipboard {
    return { copyText: (text) => navigator.clipboard.writeText(text) };
}
