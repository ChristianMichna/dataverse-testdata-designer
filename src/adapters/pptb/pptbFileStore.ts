/** Collection files through the PPTB host's native file dialogs. */
import type { FileStore } from "../../core/ports";

type FileSystemHost = Pick<ToolBoxAPI.FileSystemAPI, "saveFile" | "selectPath" | "readText">;

/** The wording of the dialogs, in the user's language. */
export interface FileDialogTexts {
    collectionType: string;
    importTitle: string;
}

export function createPptbFileStore(fileSystem: FileSystemHost, texts: FileDialogTexts): FileStore {
    const FILTERS = [{ name: texts.collectionType, extensions: ["json"] }];
    return {
        // A diagram (.svg, .mmd, .txt) goes through the same dialog, so its filter follows the file name, not the collection type.
        saveText(suggestedName, content) {
            const extension = /\.([a-z0-9]+)$/i.exec(suggestedName)?.[1]?.toLowerCase();
            const filters = extension === undefined || extension === "json" ? FILTERS : [{ name: extension.toUpperCase(), extensions: [extension] }];
            return fileSystem.saveFile(suggestedName, content, filters);
        },
        async openText() {
            const path = await fileSystem.selectPath({ type: "file", title: texts.importTitle, filters: FILTERS });
            return path === null ? null : fileSystem.readText(path);
        },
    };
}
