/**
 * The request governor: what a host sees when the tool sends many requests at once, and what the
 * tool does when Dataverse throttles it (HTTP 429, the service protection limits).
 */
import { describe, expect, it, vi } from "vitest";
import { createGovernor } from "../../src/core/governor";
import { httpError, simulatedClient, simulatedWriter, virtualClock } from "../support/simulatedHost";

/** A governor on the virtual clock; with random() = 1 the back-off is exactly its nominal length. */
function governor(options: Parameters<typeof createGovernor>[0] = {}) {
    const clock = virtualClock();
    return { clock, governor: createGovernor({ now: clock.now, sleep: clock.sleep, random: () => 1, baseDelayMs: 1000, ...options }) };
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

describe("throttling", () => {
    const throttled = (retryAfter?: number) => httpError(429, { retryAfter });

    it("waits and retries when Dataverse answers 429, with a growing back-off", async () => {
        const { clock, governor: g } = governor();
        const { client, stats } = simulatedClient(clock, (call) => (call <= 3 ? throttled() : undefined));
        await g.client(client).getJson("accounts");
        expect(stats.calls).toBe(4);
        expect(clock.sleeps).toEqual([1000, 2000, 4000]);
    });

    it("waits as long as Retry-After says", async () => {
        const { clock, governor: g } = governor();
        const { client } = simulatedClient(clock, (call) => (call === 1 ? throttled(7) : undefined));
        await g.client(client).getJson("accounts");
        expect(clock.sleeps).toEqual([7000]);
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

    it("holds back a read that is asked for while a throttled write waits", async () => {
        // A clock that stands still until the test lets the waiting requests go on.
        let time = 0;
        const waiting: Array<() => void> = [];
        const g = createGovernor({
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
        const clock = virtualClock();
        const { writer } = simulatedWriter(clock, (call) => (call === 1 ? httpError(429, { retryAfter: 5 }) : undefined));
        const { client, stats } = simulatedClient(clock);
        const write = g.writer(writer).create("contact", {});
        await vi.waitFor(() => expect(waiting).toHaveLength(1));
        const read = g.client(client).getJson("accounts");
        await vi.waitFor(() => expect(waiting).toHaveLength(2));
        expect(stats.calls).toBe(0);
        while (waiting.length > 0) waiting.shift()?.();
        await Promise.all([write, read]);
        expect(stats.calls).toBe(1);
    });

    it("sends a read again after a 503, a write not", async () => {
        const { clock, governor: g } = governor();
        const read = simulatedClient(clock, (call) => (call === 1 ? httpError(503) : undefined));
        await g.client(read.client).getJson("accounts");
        expect(read.stats.calls).toBe(2);
        const write = simulatedWriter(clock, () => httpError(503));
        await expect(g.writer(write.writer).create("contact", {})).rejects.toThrow("503");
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

    it("also governs updates and actions", async () => {
        const { clock, governor: g } = governor();
        const { writer, stats } = simulatedWriter(clock, (call) => (call <= 2 ? httpError(429) : undefined));
        const governed = g.writer(writer);
        await governed.update("contact", "id-1", {});
        await governed.execute({ name: "QualifyLead", parameters: {} });
        expect(stats.calls).toBe(4);
    });
});
