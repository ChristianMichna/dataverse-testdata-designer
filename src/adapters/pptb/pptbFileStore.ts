/** Collection files through the PPTB host's native file dialogs. */
import type { FileStore } from "../../core/ports";

type FileSystemHost = Pick<ToolBoxAPI.FileSystemAPI, "saveFile" | "selectPath" | "readText">;

const FILTERS = [{ name: "Testdata-Collection", extensions: ["json"] }];

export function createPptbFileStore(fileSystem: FileSystemHost): FileStore {
    return {
        saveText: (suggestedName, content) => fileSystem.saveFile(suggestedName, content, FILTERS),
        async openText() {
            const path = await fileSystem.selectPath({ type: "file", title: "Collection importieren", filters: FILTERS });
            return path === null ? null : fileSystem.readText(path);
        },
    };
}
