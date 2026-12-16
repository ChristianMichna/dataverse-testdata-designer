import type { LinkOpener } from "../../src/core/ports";

/** A link opener that remembers what was opened. */
export function memoryLinks() {
    const opened: string[] = [];
    const links: LinkOpener = {
        open: (url) => {
            opened.push(url);
            return Promise.resolve();
        },
    };
    return { links, opened };
}
