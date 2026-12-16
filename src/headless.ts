/**
 * The automated entry for AI agents (agents.headlessEntry in pptb.config.json, built to
 * dist/headless.cjs). PPTB calls invokeHeadless without a window. It reads metadata and checks
 * plans; creating records stays in the window, where the user confirms.
 */
import { createHeadlessClient } from "./adapters/pptb/pptbHeadlessHost";
import { runAgentTool, type AgentToolResult } from "./core/agent";

/** What PPTB hands to invokeHeadless besides the input. The caller's authToken is never used or logged. */
interface HeadlessContext {
    authToken?: string;
    updateProgress: (percent: number, message: string) => void;
    logger: { info: (message: string) => void };
}

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Only the action name is logged, never plans or values. */
function actionName(input: unknown): string {
    return typeof input === "object" && input !== null && "action" in input && typeof input.action === "string" ? input.action : "(none)";
}

export async function invokeHeadless(input: unknown, context: HeadlessContext): Promise<AgentToolResult> {
    context.logger.info(`Testdata Designer: action ${actionName(input)}`);
    context.updateProgress(10, "reading the metadata");
    let answer: AgentToolResult;
    try {
        answer = await runAgentTool(input, { client: createHeadlessClient(), now: () => new Date(), seed: randomSeed });
    } catch (error) {
        answer = { status: "error", error: error instanceof Error ? error.message : String(error) };
    }
    context.updateProgress(100, answer.status);
    return answer;
}
