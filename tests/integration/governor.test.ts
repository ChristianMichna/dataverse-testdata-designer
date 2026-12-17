/**
 * The request governor: what a host sees when the tool sends many requests at once, and what the
 * tool does when Dataverse throttles it (HTTP 429, the service protection limits).
 */
import { describe, expect, it, vi } from "vitest";
import { createGovernor } from "../../src/core/governor";
import { httpError, simulatedClient, simulatedWriter, virtualClock } from "../support/simulatedHost";

/** A governor on the virtual clock; with random() = 1 the back-off is exactly its nominal length. */
function governor() {
    const clock = virtualClock();
    return { clock, governor: createGovernor({ now: clock.now, sleep: clock.sleep, random: () => 1 }) };
}

/**
 * A governor whose waits last until the test ends them, so requests asked for during a wait can be seen
 * to wait. Ending a wait moves the clock to the end of the longest wait that has started.
 */
function heldGovernor() {
    let time = 0;
    const waiting: Array<() => void> = [];
    const governor = createGovernor({
        now: () => time,
        random: () => 1,
        sleep: (ms) => {
            const until = time + ms;
            return new Promise<void>((resolve) =>
                waiting.push(() => {
                    time = Math.max(time, until);
                    resolve();
                }),
            );
        },
    });
    return { governor, waiting, endWaits: () => waiting.splice(0).forEach((end) => end()) };
}

const urls = (count: number) => Array.from({ length: count }, (_, i) => `contacts?$top=${String(i)}`);

describe("reads", () => {
    it("never has more than eight in flight, and answers all of them", async () => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock);
        const answers = await Promise.all(urls(40).map((url) => g.client(client).getJson(url)));
        expect(answers).toHaveLength(40);
        expect(stats.calls).toBe(40);
        expect(stats.maxInFlight).toBe(8);
    });

    it("sends the same URL once while it is in flight, and again when asked later", async () => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock);
        const governed = g.client(client);
        const answers = await Promise.all([governed.getJson("accounts"), governed.getJson("accounts"), governed.getJson("accounts")]);
        expect(stats.calls).toBe(1);
        expect(answers[1]).toBe(answers[0]);
        await governed.getJson("accounts");
        expect(stats.calls).toBe(2);
    });

    it("shares a failure between callers of the same URL", async () => {
        const { clock, governor: g } = governor();
        const { client } = simulatedClient(clock, () => httpError(404));
        const governed = g.client(client);
        const results = await Promise.allSettled([governed.getJson("missing"), governed.getJson("missing")]);
        expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    });
});

describe("a failed read", () => {
    it("is asked for again by a later caller", async () => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock, (call) => (call === 1 ? httpError(404) : undefined));
        const governed = g.client(client);
        await expect(governed.getJson("missing")).rejects.toThrow();
        await expect(governed.getJson("missing")).resolves.toBeDefined();
        expect(stats.calls).toBe(2);
    });
});

describe("throttling", () => {
    const throttled = (retryAfter?: number) => httpError(429, { retryAfter });

    it("waits and retries when Dataverse answers 429, with a growing back-off", async () => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock, (call) => (call <= 3 ? throttled() : undefined));
        await g.client(client).getJson("accounts");
        expect(stats.calls).toBe(4);
        expect(clock.sleeps).toEqual([1000, 2000, 4000]);
    });

    it.each([
        ["a retryAfter property in seconds", Object.assign(httpError(429), { retryAfter: 7 }), 7000],
        ["a header of a plain object, in any case", Object.assign(httpError(429), { headers: { "Retry-After": "7" } }), 7000],
        ["a Headers object", Object.assign(httpError(429), { headers: new Headers({ "Retry-After": "7" }) }), 7000],
        ["the headers of a response object", Object.assign(httpError(429), { response: { headers: { "retry-after": "7" } } }), 7000],
        ["a Retry-After over five minutes, which is capped", httpError(429, { retryAfter: 3600 }), 300_000],
        ["a Retry-After of 0, which falls back to the back-off", httpError(429, { retryAfter: 0 }), 1000],
        ["a header that is not a number", Object.assign(httpError(429), { headers: { "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT" } }), 1000],
    ])("waits as told by %s", async (_name, error, expected) => {
        const { clock, governor: g } = governor();
        const { client } = simulatedClient(clock, (call) => (call === 1 ? error : undefined));
        await g.client(client).getJson("accounts");
        expect(clock.sleeps).toEqual([expected]);
    });

    it.each([
        ["a status code", Object.assign(new Error("x"), { status: 429 })],
        ["a response object", Object.assign(new Error("x"), { response: { status: 429 } })],
        ["Dataverse's error code", new Error("Number of requests exceeded the limit of 6000 over time window of 300 seconds. (-2147015902)")],
        ["the status in the message", new Error("Request failed with status code 429 Too Many Requests")],
    ])("recognises a throttle by %s", async (_name, error) => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock, (call) => (call === 1 ? error : undefined));
        await g.client(client).getJson("accounts");
        expect(stats.calls).toBe(2);
    });

    it("gives up after six attempts and fails with the error Dataverse sent", async () => {
        const { clock, governor: g } = governor();
        const sent = throttled();
        const { client, stats } = simulatedClient(clock, () => sent);
        await expect(g.client(client).getJson("accounts")).rejects.toBe(sent);
        expect(stats.calls).toBe(6);
    });

    it("does not retry an error that is not about load", async () => {
        const { clock, governor: g } = governor();
        const sent = httpError(400, { message: "Invalid column" });
        const { client, stats } = simulatedClient(clock, () => sent);
        await expect(g.client(client).getJson("accounts")).rejects.toBe(sent);
        expect(stats.calls).toBe(1);
        expect(clock.sleeps).toEqual([]);
    });

    it("lets every request wait while one of them is throttled, but only once", async () => {
        const { clock, governor: g } = governor();
        const { writer, stats } = simulatedWriter(clock, (call) => (call === 1 ? httpError(429, { retryAfter: 5 }) : undefined));
        const governed = g.writer(writer);
        await Promise.all(Array.from({ length: 8 }, () => governed.create("contact", {})));
        // The first request is retried after 5 s; the others that start after the pause began do not add their own wait.
        expect(clock.sleeps.reduce((a, b) => a + b, 0)).toBe(5000);
        expect(stats.arrivals.filter((t) => t > 0).every((t) => t >= 5000)).toBe(true);
    });

    it.each([
        ["a throttled write holds back a read", "write"],
        ["a throttled read holds back a write", "read"],
    ] as const)("%s", async (_name, throttledKind) => {
        const { governor: g, waiting, endWaits } = heldGovernor();
        const clock = virtualClock();
        const throttleFirst = (call: number) => (call === 1 ? httpError(429, { retryAfter: 5 }) : undefined);
        const reads = simulatedClient(clock, throttledKind === "read" ? throttleFirst : undefined);
        const writes = simulatedWriter(clock, throttledKind === "write" ? throttleFirst : undefined);
        const first = throttledKind === "write" ? g.writer(writes.writer).create("contact", {}) : g.client(reads.client).getJson("accounts");
        await vi.waitFor(() => expect(waiting).toHaveLength(1));
        const second = throttledKind === "write" ? g.client(reads.client).getJson("accounts") : g.writer(writes.writer).create("contact", {});
        await vi.waitFor(() => expect(waiting).toHaveLength(2));
        const secondStats = throttledKind === "write" ? reads.stats : writes.stats;
        expect(secondStats.calls).toBe(0);
        endWaits();
        await Promise.all([first, second]);
        expect(secondStats.calls).toBe(1);
    });

    it.each([
        ["a 502", httpError(502)],
        ["a 503", httpError(503)],
        ["a 504", httpError(504)],
        ["a message without a status", new Error("Service Unavailable")],
    ])("sends a read again after %s, a write not", async (_name, error) => {
        const { clock, governor: g } = governor();
        const read = simulatedClient(clock, (call) => (call === 1 ? error : undefined));
        await g.client(read.client).getJson("accounts");
        expect(read.stats.calls).toBe(2);
        const write = simulatedWriter(clock, () => error);
        await expect(g.writer(write.writer).create("contact", {})).rejects.toThrow();
        expect(write.stats.calls).toBe(1);
    });
});

describe("writes", () => {
    it("retries a throttled create but not one that failed for another reason", async () => {
        const { clock, governor: g } = governor();
        const throttledOnce = simulatedWriter(clock, (call) => (call === 1 ? httpError(429) : undefined));
        await expect(g.writer(throttledOnce.writer).create("contact", {})).resolves.toMatch(/^id-/);
        expect(throttledOnce.stats.calls).toBe(2);

        // A create that fails on the wire may have reached Dataverse: sending it again could make a second record.
        const broken = simulatedWriter(clock, () => httpError(500, { message: "The server did not answer" }));
        await expect(g.writer(broken.writer).create("contact", {})).rejects.toThrow("did not answer");
        expect(broken.stats.calls).toBe(1);
    });

    it("hands the extra headers of a run to the host with create, update and action, also when a request is sent again", async () => {
        const { governor: g } = governor();
        const seen: Array<[string, unknown]> = [];
        let creates = 0;
        const writer = g.writer({
            create: (_table, _record, headers) => {
                seen.push(["create", headers]);
                return ++creates === 1 ? Promise.reject(httpError(429)) : Promise.resolve("id-1");
            },
            update: (_table, _id, _record, headers) => {
                seen.push(["update", headers]);
                return Promise.resolve();
            },
            execute: (_action, headers) => {
                seen.push(["execute", headers]);
                return Promise.resolve();
            },
            associate: () => Promise.resolve(),
            delete: () => Promise.resolve(),
        });
        const headers = { "MSCRM.BypassCustomPluginExecution": "true" };
        await writer.create("contact", {}, headers);
        await writer.update("contact", "id-1", {}, headers);
        await writer.execute({ name: "WinOpportunity", parameters: {} }, headers);
        expect(seen).toEqual([
            ["create", headers],
            ["create", headers],
            ["update", headers],
            ["execute", headers],
        ]);
    });

    it("never has more than four in flight", async () => {
        const { clock, governor: g } = governor();
        const { writer, stats } = simulatedWriter(clock);
        const governed = g.writer(writer);
        await Promise.all(Array.from({ length: 100 }, () => governed.create("contact", {})));
        expect(stats.maxInFlight).toBe(4);
    });

    it("halves the requests in flight after a throttle, once per wave", async () => {
        const { clock, governor: g } = governor();
        const { writer, stats } = simulatedWriter(clock, (call) => (call <= 4 ? httpError(429, { retryAfter: 1 }) : undefined));
        const governed = g.writer(writer);
        await Promise.all(Array.from({ length: 4 }, () => governed.create("contact", {})));
        const before = stats.calls;
        stats.maxInFlight = 0;
        await Promise.all(Array.from({ length: 10 }, () => governed.create("contact", {})));
        expect(stats.calls).toBe(before + 10);
        // Four requests were throttled together: that is one wave, so 4 becomes 2, not 1.
        expect(stats.maxInFlight).toBe(2);
        // Every 20 answers without a throttle give one back.
        stats.maxInFlight = 0;
        await Promise.all(Array.from({ length: 200 }, () => governed.create("contact", {})));
        expect(stats.maxInFlight).toBe(4);
    });

    it("halves the reads in flight after a throttle and gives them back", async () => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock, (call) => (call <= 8 ? httpError(429, { retryAfter: 1 }) : undefined));
        const governed = g.client(client);
        await Promise.all(urls(8).map((url) => governed.getJson(url)));
        stats.maxInFlight = 0;
        await Promise.all(urls(10).map((url) => governed.getJson(`later-${url}`)));
        expect(stats.maxInFlight).toBe(4);
        stats.maxInFlight = 0;
        await Promise.all(urls(200).map((url) => governed.getJson(`last-${url}`)));
        expect(stats.maxInFlight).toBe(8);
    });

    it("governs batches too, and offers them only when the host does", async () => {
        const { clock, governor: g } = governor();
        const { writer, stats } = simulatedWriter(clock, (call) => (call === 1 ? httpError(429) : undefined));
        expect(g.writer(writer).createMany).toBeUndefined();
        expect(g.writer(writer).updateMany).toBeUndefined();
        const withBatches = {
            ...writer,
            createMany: (_table: string, records: unknown[]) => writer.create("contact", {}).then((id) => records.map(() => id)),
            updateMany: () => Promise.resolve(),
        };
        const governed = g.writer(withBatches);
        await expect(governed.createMany?.("contact", [{}, {}])).resolves.toHaveLength(2);
        await governed.updateMany?.("contact", [{}]);
        // The first create inside the batch is throttled once, then everything goes through.
        expect(stats.calls).toBe(2);
    });

    it("sends a throttled batch again as a whole", async () => {
        const { clock, governor: g } = governor();
        const sizes: number[] = [];
        const seen: unknown[] = [];
        const headers = { "MSCRM.BypassCustomPluginExecution": "true" };
        let attempts = 0;
        const host = {
            ...simulatedWriter(clock).writer,
            createMany: (_table: string, records: unknown[], sent?: Record<string, string>) => {
                sizes.push(records.length);
                seen.push(sent);
                return ++attempts === 1 ? Promise.reject(httpError(429, { retryAfter: 2 })) : Promise.resolve(records.map((_, i) => `id-${String(i)}`));
            },
        };
        await expect(g.writer(host).createMany?.("contact", [{}, {}, {}], headers)).resolves.toEqual(["id-0", "id-1", "id-2"]);
        expect(sizes).toEqual([3, 3]);
        // The second attempt carries the headers too.
        expect(seen).toEqual([headers, headers]);
        expect(clock.sleeps).toEqual([2000]);
    });

    it("also governs updates and actions", async () => {
        const { clock, governor: g } = governor();
        const { writer, stats } = simulatedWriter(clock, (call) => (call <= 2 ? httpError(429) : undefined));
        const governed = g.writer(writer);
        await governed.update("contact", "id-1", {});
        await governed.execute({ name: "QualifyLead", parameters: {} });
        expect(stats.calls).toBe(4);
    });
});
