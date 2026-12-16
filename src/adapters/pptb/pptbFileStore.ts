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
        saveText: (suggestedName, content) => fileSystem.saveFile(suggestedName, content, FILTERS),
        async openText() {
            const path = await fileSystem.selectPath({ type: "file", title: texts.importTitle, filters: FILTERS });
            return path === null ? null : fileSystem.readText(path);
        },
    };
}
