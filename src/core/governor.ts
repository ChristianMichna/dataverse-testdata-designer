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
 *    again, so a create that may have reached Dataverse cannot make a second record.
 */
import type { DataverseClient, DataverseWriter } from "./ports";

export interface GovernorOptions {
    maxReads?: number;
    maxWrites?: number;
    /** Attempts per request, the first one included. */
    maxAttempts?: number;
    /** The first back-off; it doubles with every attempt. */
    baseDelayMs?: number;
    maxDelayMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    /** Back-offs are between half and the full time; 1 always gives the full time. */
    random?: () => number;
}

export interface Governor {
    client(client: DataverseClient): DataverseClient;
    writer(writer: DataverseWriter): DataverseWriter;
}

/** Retry-After above this is capped: Dataverse's windows are five minutes long. */
const MAX_RETRY_AFTER_MS = 5 * 60_000;
/** Answers without a throttle that allow one more write at a time. */
const ANSWERS_PER_STEP = 20;

/** Dataverse's service protection error codes: requests per window, execution time, concurrent requests. */
const SERVICE_PROTECTION_CODE = /-2147015902|-2147015903|-2147015898/;
/** What a host that reports no status code puts in the message. */
const THROTTLE_MESSAGE = /\b429\b|too many requests|requests exceeded/i;
const UNAVAILABLE_MESSAGE = /\b50[234]\b|service unavailable/i;

type Fault = "throttle" | "unavailable" | "other";

function statusOf(error: unknown): number | undefined {
    const e = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } } | null;
    const status = e?.status ?? e?.statusCode ?? e?.response?.status;
    return typeof status === "number" ? status : undefined;
}

function classify(error: unknown): Fault {
    const status = statusOf(error);
    const message = error instanceof Error ? error.message : String(error);
    if (status === 429 || SERVICE_PROTECTION_CODE.test(message)) return "throttle";
    if (status === undefined) return THROTTLE_MESSAGE.test(message) ? "throttle" : UNAVAILABLE_MESSAGE.test(message) ? "unavailable" : "other";
    return status === 502 || status === 503 || status === 504 ? "unavailable" : "other";
}

/** The Retry-After header in milliseconds, wherever the host puts it; undefined when the answer has none. */
function retryAfterMs(error: unknown): number | undefined {
    const e = error as { retryAfter?: unknown; headers?: unknown; response?: { headers?: unknown } } | null;
    const headers = e?.headers ?? e?.response?.headers;
    let raw: unknown = e?.retryAfter;
    if (raw === undefined && headers && typeof (headers as { get?: unknown }).get === "function")
        raw = (headers as { get(name: string): unknown }).get("retry-after");
    else if (raw === undefined && headers && typeof headers === "object") {
        const key = Object.keys(headers).find((name) => name.toLowerCase() === "retry-after");
        raw = key && (headers as Record<string, unknown>)[key];
    }
    const seconds = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseFloat(raw) : Number.NaN;
    return Number.isFinite(seconds) && seconds >= 0 ? Math.min(MAX_RETRY_AFTER_MS, seconds * 1000) : undefined;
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

export function createGovernor(options: GovernorOptions = {}): Governor {
    const {
        maxReads = 8,
        maxWrites = 4,
        maxAttempts = 6,
        baseDelayMs = 1000,
        maxDelayMs = 60_000,
        now = Date.now,
        sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
        random = Math.random,
    } = options;
    const reads = new Gate(maxReads);
    const writes = new Gate(maxWrites);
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
                if (!retryable.has(fault) || attempt >= maxAttempts) throw error;
                const nominal = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
                const delay = retryAfterMs(error) ?? nominal * (0.5 + 0.5 * random());
                pausedUntil = Math.max(pausedUntil, now() + delay);
                if (fault === "throttle" && startedInWave === wave) {
                    wave++;
                    reads.halve();
                    writes.halve();
                }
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
                getJson(url) {
                    const known = inFlight.get(url);
                    if (known) return known;
                    const request = govern(reads, READ_FAULTS, () => client.getJson(url)).finally(() => inFlight.delete(url));
                    inFlight.set(url, request);
                    return request;
                },
            };
        },
        writer: (writer) => ({
            create: (table, record) => write(() => writer.create(table, record)),
            update: (table, id, record) => write(() => writer.update(table, id, record)),
            execute: (action) => write(() => writer.execute(action)),
        }),
    };
}
