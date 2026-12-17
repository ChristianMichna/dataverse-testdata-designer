/**
 * A saved copy of the metadata the tool has read, so a new window shows the tables and the columns it saw
 * last time at once while the fresh answer is on its way. It holds names, types and options only: no records
 * and nothing about the sign-in. One copy per environment and language, kept through `Preferences`;
 * reading and writing are best effort, a host that refuses just has no saved copy.
 */
import type { TableDetail, TableSummary } from "../core/metadata";
import type { Preferences } from "../core/ports";

/** Bump when TableSummary or TableDetail change shape: an older copy is then ignored. */
const FORMAT = 1;
/** Opening a table adds up to a few hundred columns; this keeps the saved copy of one environment in the low megabytes. */
export const MAX_STORED_TABLES = 40;
const SAVE_DELAY_MS = 1000;

interface CacheScope {
    environmentUrl: string;
    /** The Dataverse language the names are in (see labelReader). */
    languageCode: number | undefined;
}

/** What the last visit left for one environment and language. Reads are immediate, writes are saved a moment later. */
export interface CacheSession {
    catalog(): TableSummary[] | undefined;
    table(name: string): TableDetail | undefined;
    putCatalog(catalog: TableSummary[]): void;
    putTable(name: string, detail: TableDetail): void;
}

export interface MetadataCache {
    open(scope: CacheScope): Promise<CacheSession>;
    /** Writes what is waiting right away, e.g. when the window goes away. */
    flush(): Promise<void>;
}

interface Entry {
    version: number;
    catalog?: TableSummary[];
    tables: Record<string, { usedAt: number; detail: TableDetail }>;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Anything that does not look like what this tool wrote counts as "nothing saved". */
function parse(value: unknown): Entry | undefined {
    if (!isObject(value) || value.version !== FORMAT || !isObject(value.tables)) return undefined;
    const catalog = value.catalog;
    if (catalog !== undefined && !(Array.isArray(catalog) && catalog.every((t) => isObject(t) && typeof t.logicalName === "string"))) return undefined;
    const tables: Entry["tables"] = {};
    for (const [name, saved] of Object.entries(value.tables)) {
        if (!isObject(saved) || typeof saved.usedAt !== "number" || !isObject(saved.detail)) continue;
        if (isObject(saved.detail.table) && Array.isArray(saved.detail.columns))
            tables[name] = { usedAt: saved.usedAt, detail: saved.detail as unknown as TableDetail };
    }
    return { version: FORMAT, catalog: catalog as TableSummary[] | undefined, tables };
}

const keyOf = ({ environmentUrl, languageCode }: CacheScope) =>
    `metadata:${environmentUrl.trim().toLowerCase().replace(/\/+$/, "")}:${languageCode ?? "default"}`;

export function createMetadataCache(preferences: Preferences, options: { saveDelayMs?: number } = {}): MetadataCache {
    const delay = options.saveDelayMs ?? SAVE_DELAY_MS;
    const open = new Map<string, Entry>();
    const unsaved = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stamp = 0;
    /** Increasing, so the table touched last is the most recent even within one millisecond. */
    const now = () => (stamp = Math.max(Date.now(), stamp + 1));

    /** A host may throw instead of rejecting (an older PPTB without settings): both count as "not available". */
    const attempt = <T>(action: () => Promise<T> | T): Promise<T | undefined> =>
        Promise.resolve()
            .then(action)
            .catch(() => undefined);

    const write = async () => {
        timer = undefined;
        const keys = [...unsaved];
        unsaved.clear();
        for (const key of keys) {
            const entry = open.get(key);
            if (entry) await attempt(() => preferences.set(key, entry));
        }
    };
    const schedule = (key: string) => {
        unsaved.add(key);
        clearTimeout(timer);
        timer = setTimeout(() => void write(), delay);
    };

    return {
        async open(scope) {
            const key = keyOf(scope);
            let entry = open.get(key);
            if (!entry) {
                entry = parse(await attempt(() => preferences.get(key))) ?? { version: FORMAT, tables: {} };
                open.set(key, entry);
            }
            const current = entry;
            return {
                catalog: () => current.catalog,
                table(name) {
                    const saved = current.tables[name];
                    if (saved) saved.usedAt = now();
                    return saved?.detail;
                },
                putCatalog(catalog) {
                    if (JSON.stringify(catalog) === JSON.stringify(current.catalog)) return;
                    current.catalog = catalog;
                    schedule(key);
                },
                putTable(name, detail) {
                    const known = current.tables[name];
                    if (known && JSON.stringify(known.detail) === JSON.stringify(detail)) {
                        known.usedAt = now();
                        return;
                    }
                    current.tables[name] = { usedAt: now(), detail };
                    const recent = Object.entries(current.tables).sort(([, a], [, b]) => b.usedAt - a.usedAt);
                    current.tables = Object.fromEntries(recent.slice(0, MAX_STORED_TABLES));
                    schedule(key);
                },
            };
        },
        async flush() {
            clearTimeout(timer);
            await write();
        },
    };
}
