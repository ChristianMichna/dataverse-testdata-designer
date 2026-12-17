/**
 * Writing many records with few requests. A host that can (PPTB createMultiple and updateMultiple) takes
 * a whole batch in one request; a batch that Dataverse rejects is sent again record by record, so each
 * record keeps its own failure message. Hosts without batches just send single requests.
 */

/** Records per request. Dataverse recommends batches of about this size for bulk operations. */
export const BATCH_SIZE = 100;

/** Requests in flight at once: fast enough for test data, gentle on the service protection limits. The governor lowers it while Dataverse throttles. */
export const PARALLEL_REQUESTS = 4;

export type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Answers that do not say whether Dataverse did the work: sending the records again could create them twice. */
const UNCERTAIN = /time(d)?[ -]?out|ETIMEDOUT|ECONNRESET|ECONNABORTED|socket hang up|network|aborted|\b50[234]\b|service unavailable/i;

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

async function oneByOne<Item, Value>(items: readonly Item[], single: (item: Item) => Promise<Value>): Promise<Array<Outcome<Value>>> {
    const outcomes: Array<Outcome<Value>> = [];
    await inParallel(
        items.map((item, index) => ({ item, index })),
        PARALLEL_REQUESTS,
        async ({ item, index }) => {
            outcomes[index] = await single(item).then(
                (value) => ({ ok: true, value }),
                (error: unknown) => ({ ok: false, message: messageOf(error) }),
            );
        },
    );
    return outcomes;
}

/** Tells a run which batches Dataverse refused although every record worked on its own: they are not tried again. */
export type GivenUp = Set<string>;

/**
 * What happened to each item, in order. The items go in one `batch` request when the host has one and there is more
 * than one item. When Dataverse rejects the batch they are sent one by one, unless the answer is uncertain (a time-out:
 * the records may exist). When all of them then work, the batch itself is the problem (not supported for this table), and
 * `key` is remembered in `givenUp` so the run does not try it again.
 */
export async function batchOrSingles<Item, Value>(
    items: readonly Item[],
    options: { key: string; givenUp: GivenUp; batch?: (items: readonly Item[]) => Promise<Value[]>; single: (item: Item) => Promise<Value> },
): Promise<Array<Outcome<Value>>> {
    const { key, givenUp, batch, single } = options;
    if (!batch || items.length < 2 || givenUp.has(key)) return oneByOne(items, single);
    try {
        const values = await batch(items);
        if (values.length === items.length) return values.map((value) => ({ ok: true, value }));
        // Dataverse did the work but the answer does not match: the records exist, so they must not be created again.
        return items.map(() => ({ ok: false, message: `Dataverse answered ${String(items.length)} records with ${String(values.length)} results.` }));
    } catch (error) {
        if (UNCERTAIN.test(messageOf(error))) return items.map(() => ({ ok: false, message: messageOf(error) }));
    }
    const outcomes = await oneByOne(items, single);
    if (outcomes.every((outcome) => outcome.ok)) givenUp.add(key);
    return outcomes;
}
