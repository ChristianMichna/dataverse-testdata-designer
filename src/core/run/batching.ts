/**
 * Writing many records with few requests. A host that can (PPTB createMultiple and updateMultiple) takes
 * a whole batch in one request; a batch that Dataverse rejects is sent again record by record, so each
 * record keeps its own failure message. Hosts without batches just send single requests.
 */
import { mayHaveWritten, messageOf } from "../errors";

/** Records per request. Dataverse recommends batches of about this size for bulk operations. */
export const BATCH_SIZE = 100;

/** Requests in flight at once: fast enough for test data, gentle on the service protection limits. The governor lowers it while Dataverse throttles. */
export const PARALLEL_REQUESTS = 4;

export type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

/** Why a request that was never sent counts as failed after an abort. */
export const NOT_SENT = "The run was stopped before this request was sent.";

/** Runs `work` for the items with at most `limit` running at once, and starts none once the signal is aborted. */
export async function inParallel<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>, signal?: AbortSignal) {
    let next = 0;
    const worker = async () => {
        while (next < items.length && !signal?.aborted) await work(items[next++] as T);
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** The items in groups of at most `size`, in order. */
export function inGroups<T>(items: readonly T[], size: number): T[][] {
    return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

/** One request per item, a few at a time. After an abort the items not yet sent end as failed with NOT_SENT. */
export async function sendOneByOne<Item, Value>(
    items: readonly Item[],
    single: (item: Item) => Promise<Value>,
    signal?: AbortSignal,
): Promise<Array<Outcome<Value>>> {
    const outcomes: Array<Outcome<Value>> = items.map(() => ({ ok: false, message: NOT_SENT }));
    await inParallel(
        items.map((item, index) => ({ item, index })),
        PARALLEL_REQUESTS,
        async ({ item, index }) => {
            outcomes[index] = await single(item).then(
                (value) => ({ ok: true, value }),
                (error: unknown) => ({ ok: false, message: messageOf(error) }),
            );
        },
        signal,
    );
    return outcomes;
}

/** Tells a run which batches Dataverse refused although every record worked on its own: they are not tried again. */
export type GivenUp = Set<string>;

/**
 * What happened to each item, in order. The items go in one `batch` request when the host has one and there is more
 * than one item. When Dataverse refuses the batch they are sent one by one, so each record keeps its own message. That
 * relies on a refused batch having created nothing, which Dataverse guarantees for standard tables (one transaction; the
 * live contract suite checks it). It is not done when the answer leaves open whether Dataverse did the work (a time-out,
 * a server error): the records may exist, and sending them again could create them twice. An `idempotent` batch (an update)
 * is sent one by one in that case too: doing it twice changes nothing.
 * When all items then work on their own, the batch itself is the problem (for example not supported for this table), and
 * `key` is remembered in `givenUp` so the run does not try it again. A transient refusal (a lock) can end up there too,
 * which only costs speed.
 */
export async function batchOrSingles<Item, Value>(
    items: readonly Item[],
    options: {
        key: string;
        givenUp: GivenUp;
        batch?: (items: readonly Item[]) => Promise<Value[]>;
        single: (item: Item) => Promise<Value>;
        signal?: AbortSignal;
        /** An update: doing it twice changes nothing, so an uncertain answer may be followed by single requests. */
        idempotent?: boolean;
    },
): Promise<Array<Outcome<Value>>> {
    const { key, givenUp, batch, single, signal, idempotent = false } = options;
    if (!batch || items.length < 2 || givenUp.has(key)) return sendOneByOne(items, single, signal);
    if (signal?.aborted) return items.map(() => ({ ok: false, message: NOT_SENT }));
    try {
        const values = await batch(items);
        if (values.length === items.length) return values.map((value) => ({ ok: true, value }));
        // Dataverse did the work but the answer does not match: the records exist, so they must not be created again.
        return items.map(() => ({ ok: false, message: `Dataverse answered ${String(items.length)} records with ${String(values.length)} results.` }));
    } catch (error) {
        if (!idempotent && mayHaveWritten(error)) {
            const message = `${messageOf(error)} The records may exist in Dataverse; the cleanup removes them by their run prefix.`;
            return items.map(() => ({ ok: false, message }));
        }
    }
    const outcomes = await sendOneByOne(items, single, signal);
    if (outcomes.every((outcome) => outcome.ok)) givenUp.add(key);
    return outcomes;
}
