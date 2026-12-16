/**
 * The automated entry for AI agents (agents.headlessEntry in pptb.config.json, built to
 * dist/headless.cjs). PPTB calls invokeHeadless without a window. It reads metadata and checks
 * plans; creating records stays in the window, where the user confirms.
 */
import { createHeadlessClient } from "./adapters/pptb/pptbHeadlessHost";
import { errorAnswer, runAgentTool, type AgentToolResult } from "./core/agent";

/** What PPTB hands to invokeHeadless besides the input. The caller's authToken is deliberately not used or logged. */
interface HeadlessContext {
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
        answer = errorAnswer(error);
    }
    // An error text names what to change (table names, a missing connection), never record values.
    const ending = answer.status === "error" ? `error: ${answer.error}` : answer.status;
    context.logger.info(`Testdata Designer: ${actionName(input)} finished with status ${ending}`);
    context.updateProgress(100, answer.status);
    return answer;
}
