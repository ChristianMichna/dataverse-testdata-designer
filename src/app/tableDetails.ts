/**
 * Table metadata of the connected environment, loaded once per table and shared by the
 * explorer, the columns tab and the plan. clear() starts over, for example after a reload,
 * and bumps the generation so results of earlier requests can be recognised and dropped.
 */
import { loadTableDetail, type TableDetail } from "../core/metadata";
import type { DataverseClient } from "../core/ports";
import type { CacheSession } from "./metadataCache";

export interface TableDetails {
    get(table: string): Promise<TableDetail>;
    /** Only what was read in this window, so it is as fresh as the connection. */
    peek(table: string): TableDetail | undefined;
    /** The copy the last visit saved, possibly out of date: something to show while `get` is on its way. */
    stored(table: string): TableDetail | undefined;
    /** Saves what `get` reads from now on in this session, and offers its content through `stored`. Null stops that. */
    attach(session: CacheSession | null): void;
    clear(): void;
    /** The Dataverse language names are read in (see labelReader). */
    readonly languageCode: number | undefined;
    /** Switches the language of the names and starts over: everything loaded so far was in the old one. */
    setLanguage(languageCode: number | undefined): void;
    readonly generation: number;
}

/** `languageCode`: the Dataverse language the names are shown in (see labelReader). */
export function createTableDetails(client: DataverseClient, initialLanguageCode?: number): TableDetails {
    let languageCode = initialLanguageCode;
    let pending = new Map<string, Promise<TableDetail>>();
    let loaded = new Map<string, TableDetail>();
    let generation = 0;
    let session: CacheSession | null = null;
    // The saved copy belongs to one connection and language, so starting over lets go of it.
    const clear = () => {
        pending = new Map();
        loaded = new Map();
        session = null;
        generation++;
    };
    return {
        get(table) {
            const known = pending.get(table);
            if (known) return known;
            const forGeneration = generation;
            const request = loadTableDetail(client, table, languageCode).then(
                (detail) => {
                    if (forGeneration === generation) {
                        loaded.set(table, detail);
                        session?.putTable(table, detail);
                    }
                    return detail;
                },
                (error: unknown) => {
                    if (forGeneration === generation) pending.delete(table); // a later pick may retry
                    throw error;
                },
            );
            pending.set(table, request);
            return request;
        },
        peek: (table) => loaded.get(table),
        stored: (table) => session?.table(table),
        attach(next) {
            session = next;
        },
        clear,
        get languageCode() {
            return languageCode;
        },
        setLanguage(code) {
            languageCode = code;
            clear();
        },
        get generation() {
            return generation;
        },
    };
}
