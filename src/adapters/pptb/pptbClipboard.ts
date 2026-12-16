/** The clipboard through the PPTB host, which works where the webview has no clipboard permission. */
import type { Clipboard } from "../../core/ports";

export function createPptbClipboard(utils: Pick<ToolBoxAPI.UtilsAPI, "copyToClipboard">): Clipboard {
    return { copyText: (text) => utils.copyToClipboard(text) };
}
