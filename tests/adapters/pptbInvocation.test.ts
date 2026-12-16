/** The PPTB invocation adapter with a stand-in host: what the agent sent, and the answer that goes back. */
import { describe, expect, it } from "vitest";
import { createPptbInvocation } from "../../src/adapters/pptb/pptbInvocation";

describe("PPTB invocation", () => {
    it("hands over what the agent sent without PPTB's own metadata", async () => {
        const invocation = createPptbInvocation({
            getLaunchContext: () => Promise.resolve({ action: "run", plan: { nodes: [] }, __pptb: { source: "mcp", mode: "two-way" } }),
            returnData: () => Promise.resolve(),
        });
        expect(await invocation.getLaunch()).toEqual({ action: "run", plan: { nodes: [] } });
    });

    it("has no launch when the user opened the tool, and passes the answer on", async () => {
        const returned: unknown[] = [];
        const invocation = createPptbInvocation({
            getLaunchContext: () => Promise.resolve(null),
            returnData: (answer) => {
                returned.push(answer);
                return Promise.resolve();
            },
        });
        expect(await invocation.getLaunch()).toBeNull();
        await invocation.returnData({ status: "cancelled" });
        expect(returned).toEqual([{ status: "cancelled" }]);
    });
});
