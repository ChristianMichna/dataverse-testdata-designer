/** Links in the browser profile of the active connection, where the user is already signed in. */
import type { LinkOpener } from "../../core/ports";

export function createPptbLinks(utils: Pick<ToolBoxAPI.UtilsAPI, "openInConnectionBrowser">): LinkOpener {
    return { open: (url) => utils.openInConnectionBrowser(url) };
}
