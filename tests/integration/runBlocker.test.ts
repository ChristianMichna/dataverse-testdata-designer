/**
 * Why "Start run" does nothing: the first thing the user can fix, in a fixed order.
 */
import { describe, expect, it } from "vitest";
import { runBlocker, type RunReadiness } from "../../src/ui/runBlocker";

const ready: RunReadiness = { running: false, connected: true, cards: 2, loaded: true, problems: 0, records: 5 };

describe("runBlocker", () => {
    it("is null when the run can start", () => {
        expect(runBlocker(ready)).toBeNull();
    });

    it.each([
        ["a run is going", { running: true }, "running"],
        ["no environment", { connected: false }, "notConnected"],
        ["no cards", { cards: 0, records: 0 }, "noCards"],
        ["metadata still loading", { loaded: false }, "loading"],
        ["problems", { problems: 3 }, "problems"],
        ["cards that create nothing", { records: 0 }, "noCards"],
    ] as const)("names %s", (_, change, blocker) => {
        expect(runBlocker({ ...ready, ...change })).toBe(blocker);
    });

    it("reports the earliest of several blockers", () => {
        const all: RunReadiness = { running: true, connected: false, cards: 0, loaded: false, problems: 2, records: 0 };
        expect(runBlocker(all)).toBe("running");
        expect(runBlocker({ ...all, running: false })).toBe("notConnected");
        expect(runBlocker({ ...all, running: false, connected: true })).toBe("noCards");
        expect(runBlocker({ ...all, running: false, connected: true, cards: 1 })).toBe("loading");
        expect(runBlocker({ ...all, running: false, connected: true, cards: 1, loaded: true })).toBe("problems");
    });
});
