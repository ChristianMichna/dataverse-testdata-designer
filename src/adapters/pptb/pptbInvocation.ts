/**
 * InvocationHost on the PPTB invocation API: the input an agent launched the tool with, and the
 * way back to it. The `__pptb` entry PPTB adds to the input is kept apart from what the agent sent.
 */
import type { InvocationHost } from "../../core/ports";

export function createPptbInvocation(invocation: Pick<ToolBoxAPI.InvocationAPI, "getLaunchContext" | "returnData">): InvocationHost {
    return {
        async getLaunch() {
            const context = await invocation.getLaunchContext();
            if (!context) return null;
            return Object.fromEntries(Object.entries(context).filter(([key]) => key !== "__pptb"));
        },
        returnData: (answer) => invocation.returnData(answer),
    };
}
