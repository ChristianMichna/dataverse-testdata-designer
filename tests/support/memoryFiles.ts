import type { FileStore } from "../../src/core/ports";

/** A FileStore without dialogs: remembers saved files and opens the given text. */
export function memoryFiles(openWith: string | null = null) {
    const saved: Array<{ name: string; content: string }> = [];
    const files: FileStore = {
        saveText: (name, content) => {
            saved.push({ name, content });
            return Promise.resolve(`/tmp/${name}`);
        },
        openText: () => Promise.resolve(openWith),
    };
    return { files, saved };
}
