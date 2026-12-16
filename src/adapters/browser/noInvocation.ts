import type { InvocationHost } from "../../core/ports";

/** Outside PPTB (npm run dev) nobody launches the tool: the user always opens it. */
export function createNoInvocation(): InvocationHost {
    return { getLaunch: () => Promise.resolve(null), returnData: () => Promise.resolve() };
}
