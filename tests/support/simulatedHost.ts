/**
 * A Dataverse host with a clock you control, for tests of request handling: how many requests
 * are sent, how many are in flight at once, and what happens when the service throttles.
 * Time is virtual: `sleep` advances the clock at once, so a back-off of minutes costs no test time.
 */
import type { ActionRequest, AssociationRequest, DataverseClient, DataverseWriter } from "../../src/core/ports";

export interface VirtualClock {
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    /** Every wait asked for, in order. */
    readonly sleeps: number[];
}

export function virtualClock(): VirtualClock {
    let time = 0;
    const sleeps: number[] = [];
    return {
        now: () => time,
        sleep: (ms) => {
            sleeps.push(ms);
            time += ms;
            return Promise.resolve();
        },
        sleeps,
    };
}

/** The error a host raises for an HTTP answer. `retryAfter` is the Retry-After header in seconds. */
export function httpError(status: number, extra: { retryAfter?: number; message?: string } = {}): Error {
    return Object.assign(new Error(extra.message ?? `Request failed with status ${String(status)}`), {
        status,
        ...(extra.retryAfter === undefined ? {} : { headers: { "retry-after": String(extra.retryAfter) } }),
    });
}

export interface RequestStats {
    /** Requests that reached the host, retries included. */
    calls: number;
    /** The most requests the host had in flight at one moment. */
    maxInFlight: number;
    /** The virtual time each request arrived. */
    arrivals: number[];
}

/**
 * Wraps a request function: counts it, tracks how many are in flight, lets it take a moment (so
 * requests really overlap) and rejects with `reject(callNumber)` while that returns an error.
 */
export function simulate<A extends unknown[], R>(
    work: (...args: A) => Promise<R>,
    stats: RequestStats,
    clock: VirtualClock,
    reject: (call: number) => Error | undefined = () => undefined,
): (...args: A) => Promise<R> {
    let inFlight = 0;
    return async (...args) => {
        const call = ++stats.calls;
        stats.arrivals.push(clock.now());
        inFlight++;
        stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
        try {
            await new Promise((resolve) => setTimeout(resolve, 0));
            const error = reject(call);
            if (error) throw error;
            return await work(...args);
        } finally {
            inFlight--;
        }
    };
}

export const newStats = (): RequestStats => ({ calls: 0, maxInFlight: 0, arrivals: [] });

/** A client that answers every URL with `{ value: [] }`. */
export function simulatedClient(clock: VirtualClock, reject?: (call: number) => Error | undefined): { client: DataverseClient; stats: RequestStats } {
    const stats = newStats();
    const getJson = simulate((url: string) => Promise.resolve({ value: [], url }), stats, clock, reject);
    return { client: { getEnvironment: () => Promise.resolve(null), getJson }, stats };
}

/** A writer that creates a numbered record for every request. */
export function simulatedWriter(clock: VirtualClock, reject?: (call: number) => Error | undefined): { writer: DataverseWriter; stats: RequestStats } {
    const stats = newStats();
    let next = 0;
    const create = simulate<[string, Record<string, unknown>], string>(() => Promise.resolve(`id-${String(++next)}`), stats, clock, reject);
    const update = simulate<[string, string, Record<string, unknown>], undefined>(() => Promise.resolve(undefined), stats, clock, reject);
    const execute = simulate<[ActionRequest], undefined>(() => Promise.resolve(undefined), stats, clock, reject);
    const associate = simulate<[AssociationRequest], undefined>(() => Promise.resolve(undefined), stats, clock, reject);
    const remove = simulate<[string, string], undefined>(() => Promise.resolve(undefined), stats, clock, reject);
    return { writer: { create, update, delete: remove, execute, associate }, stats };
}
