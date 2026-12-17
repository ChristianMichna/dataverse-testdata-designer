/**
 * The request governor: keeps the tool inside what Dataverse tolerates. It sits between the core and
 * the host as a decorator on the ports, so every host (windowed, headless, VS Code) gets it and the core
 * code does not know it is there.
 *
 *  - Reads: at most 8 in flight, and one request for several callers of the same URL at the same time.
 *  - Writes: at most 4 in flight.
 *  - Throttling (HTTP 429, the service protection limits): the request waits as long as Retry-After says, or
 *    for an exponentially growing time, and is sent again. The wait is shared: no other request starts
 *    before it is over. The first throttle of a wave halves the requests in flight; every 20 answers
 *    without a throttle give one back.
 *  - Reads are also sent again after a 502, 503 or 504. A write that fails for any other reason is never sent
 *    again by the governor, so a create that may have reached Dataverse cannot make a second record. This holds for
 *    batches (createMany, updateMany) as well: a throttled batch is sent again as a whole, which is safe because
 *    Dataverse refused it before running anything. What a run does with a batch that failed for another reason
 *    (see run/batching) is its own rule.
 */
import { isRecord, messageOf, statusOf, THROTTLE_MESSAGE, UNAVAILABLE_MESSAGE } from "./errors";
import type { DataverseClient, DataverseWriter, RequestHeaders } from "./ports";

/** What the governor needs from the outside world, so tests run on a virtual clock. `random()` is in [0, 1). */
export interface GovernorClock {
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    random: () => number;
}

export interface Governor {
    client(client: DataverseClient): DataverseClient;
    writer(writer: DataverseWriter): DataverseWriter;
}

const MAX_READS = 8;
const MAX_WRITES = 4;
/** Attempts per request, the first one included. */
const MAX_ATTEMPTS = 6;
/** The first back-off; it doubles with every attempt, so the longest one is 16 s. */
const BASE_DELAY_MS = 1000;
/** Retry-After above this is capped: Dataverse's windows are five minutes long. */
const MAX_RETRY_AFTER_MS = 5 * 60_000;
/** Answers without a throttle that allow one more write at a time. */
const ANSWERS_PER_STEP = 20;

/** Dataverse's service protection error codes: requests per window, execution time, concurrent requests. */
const SERVICE_PROTECTION_CODE = /-2147015902|-2147015903|-2147015898/;

type Fault = "throttle" | "unavailable" | "other";

function classify(error: unknown): Fault {
    const status = statusOf(error);
    const message = messageOf(error);
    if (status === 429 || SERVICE_PROTECTION_CODE.test(message)) return "throttle";
    if (status === undefined) {
        if (THROTTLE_MESSAGE.test(message)) return "throttle";
        return UNAVAILABLE_MESSAGE.test(message) ? "unavailable" : "other";
    }
    return status === 502 || status === 503 || status === 504 ? "unavailable" : "other";
}

/** A header of a `Headers`-like object (with `get`) or of a plain object, whatever the case of its name. */
function header(headers: unknown, name: string): unknown {
    if (!isRecord(headers)) return undefined;
    if (typeof headers.get === "function") return (headers.get as (name: string) => unknown)(name);
    const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
    return key === undefined ? undefined : headers[key];
}

/** The Retry-After header in milliseconds, where the host puts it (`retryAfter` or `headers`, also under `response`); undefined when absent or 0. */
function retryAfterMs(error: unknown): number | undefined {
    if (!isRecord(error)) return undefined;
    const headers = error.headers ?? (isRecord(error.response) ? error.response.headers : undefined);
    const raw = error.retryAfter ?? header(headers, "retry-after");
    const seconds = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseFloat(raw) : Number.NaN;
    return seconds > 0 ? Math.min(MAX_RETRY_AFTER_MS, seconds * 1000) : undefined;
}

/** Lets a limited number of requests run at once; the limit can change while requests wait. */
class Gate {
    private inFlight = 0;
    private answers = 0;
    private readonly waiting: Array<() => void> = [];

    private limit: number;

    constructor(private readonly max: number) {
        this.limit = max;
    }

    /** Resolves when the request may start; its place is counted from then on. */
    async acquire(): Promise<void> {
        if (this.inFlight < this.limit) this.inFlight++;
        else await new Promise<void>((resolve) => this.waiting.push(resolve));
    }

    release(): void {
        this.inFlight--;
        this.admit();
    }

    /** Counts an answer; every ANSWERS_PER_STEP of them give back one request at a time, up to the maximum. */
    answered(): void {
        if (++this.answers < ANSWERS_PER_STEP || this.limit >= this.max) return;
        this.answers = 0;
        this.limit++;
        this.admit();
    }

    halve(): void {
        this.limit = Math.max(1, Math.floor(this.limit / 2));
        this.answers = 0;
    }

    private admit(): void {
        while (this.inFlight < this.limit && this.waiting.length > 0) {
            this.inFlight++;
            this.waiting.shift()?.();
        }
    }
}

export function createGovernor({ now, sleep, random }: GovernorClock): Governor {
    const reads = new Gate(MAX_READS);
    const writes = new Gate(MAX_WRITES);
    let pausedUntil = 0;
    /** Counts the waves of throttling, so a wave of simultaneous 429s halves the limits once. */
    let wave = 0;

    async function pause(): Promise<void> {
        for (let wait = pausedUntil - now(); wait > 0; wait = pausedUntil - now()) await sleep(wait);
    }

    /** Runs `request` through `gate`; sends it again when the answer says it did not reach Dataverse or Dataverse asked to wait. */
    async function govern<T>(gate: Gate, retryable: ReadonlySet<Fault>, request: () => Promise<T>): Promise<T> {
        for (let attempt = 1; ; attempt++) {
            await gate.acquire();
            const startedInWave = wave;
            try {
                await pause();
                const answer = await request();
                gate.answered();
                return answer;
            } catch (error) {
                const fault = classify(error);
                if (!retryable.has(fault)) throw error;
                // Even a request that gives up slows the others down.
                const backOff = BASE_DELAY_MS * 2 ** (attempt - 1) * (0.5 + 0.5 * random());
                pausedUntil = Math.max(pausedUntil, now() + (retryAfterMs(error) ?? backOff));
                if (fault === "throttle" && startedInWave === wave) {
                    wave++;
                    reads.halve();
                    writes.halve();
                }
                if (attempt >= MAX_ATTEMPTS) throw error;
            } finally {
                gate.release();
            }
        }
    }

    const READ_FAULTS: ReadonlySet<Fault> = new Set(["throttle", "unavailable"]);
    const WRITE_FAULTS: ReadonlySet<Fault> = new Set(["throttle"]);
    const write = <T>(request: () => Promise<T>) => govern(writes, WRITE_FAULTS, request);

    return {
        client(client) {
            const inFlight = new Map<string, Promise<unknown>>();
            return {
                getEnvironment: () => client.getEnvironment(),
                // A caller that asks while an equal request is in flight gets that answer: not for a read that must see a write made after it started.
                getJson(url) {
                    const known = inFlight.get(url);
                    if (known) return known;
                    const request = govern(reads, READ_FAULTS, () => client.getJson(url)).finally(() => inFlight.delete(url));
                    inFlight.set(url, request);
                    return request;
                },
            };
        },
        writer(host) {
            const createMany = host.createMany?.bind(host);
            const updateMany = host.updateMany?.bind(host);
            return {
                create: (table, record, headers) => write(() => host.create(table, record, headers)),
                update: (table, id, record, headers) => write(() => host.update(table, id, record, headers)),
                delete: (table, id, headers) => write(() => host.delete(table, id, headers)),
                execute: (action, headers) => write(() => host.execute(action, headers)),
                associate: (link) => write(() => host.associate(link)),
                // A host without batches has none to govern, and the run knows it by their absence.
                ...(createMany && {
                    createMany: (table: string, records: Array<Record<string, unknown>>, headers?: RequestHeaders) =>
                        write(() => createMany(table, records, headers)),
                }),
                ...(updateMany && {
                    updateMany: (table: string, records: Array<Record<string, unknown>>, headers?: RequestHeaders) =>
                        write(() => updateMany(table, records, headers)),
                }),
            };
        },
    };
}
