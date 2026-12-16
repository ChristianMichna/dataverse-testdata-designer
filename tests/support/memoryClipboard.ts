import type { Clipboard } from "../../src/core/ports";

/** A clipboard that remembers what was copied. */
export function memoryClipboard() {
    const copied: string[] = [];
    const clipboard: Clipboard = {
        copyText: (text) => {
            copied.push(text);
            return Promise.resolve();
        },
    };
    return { clipboard, copied };
}
