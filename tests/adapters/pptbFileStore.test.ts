/**
 * The PPTB file adapter with a stand-in host: a cancelled dialog means "nothing", and the
 * chosen file is read through the host.
 */
import { describe, expect, it } from "vitest";
import { createPptbFileStore } from "../../src/adapters/pptb/pptbFileStore";

function host(selected: string | null) {
    const read: string[] = [];
    const filters: unknown[] = [];
    const fileSystem: Parameters<typeof createPptbFileStore>[0] = {
        saveFile: (name: string, _content: string, saveFilters?: unknown) => {
            filters.push(saveFilters);
            return Promise.resolve(`C:/Users/dev/${name}`);
        },
        selectPath: () => Promise.resolve(selected),
        readText: (path: string) => {
            read.push(path);
            return Promise.resolve('{"format":"tdg-collection"}');
        },
    };
    return { files: createPptbFileStore(fileSystem, { collectionType: "Testdata collection", importTitle: "Import collection" }), read, filters };
}

describe("PPTB file store", () => {
    it("reads the file the user picked", async () => {
        const { files, read } = host("C:/Users/dev/plan.tdg.json");
        expect(await files.openText()).toBe('{"format":"tdg-collection"}');
        expect(read).toEqual(["C:/Users/dev/plan.tdg.json"]);
    });

    it("returns null and reads nothing when the dialog is cancelled", async () => {
        const { files, read } = host(null);
        expect(await files.openText()).toBeNull();
        expect(read).toEqual([]);
    });

    it("returns where the host saved the file", async () => {
        const { files } = host(null);
        expect(await files.saveText("plan.tdg.json", "{}")).toBe("C:/Users/dev/plan.tdg.json");
    });

    it("offers the file type of the name in the save dialog", async () => {
        const { files, filters } = host(null);
        await files.saveText("plan.tdg.json", "{}");
        await files.saveText("plan.svg", "<svg/>");
        expect(filters).toEqual([[{ name: "Testdata collection", extensions: ["json"] }], [{ name: "SVG", extensions: ["svg"] }]]);
    });
});
