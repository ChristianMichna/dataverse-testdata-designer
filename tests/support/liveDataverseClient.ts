/**
 * Test-only DataverseClient for a live environment. Never shipped with the tool:
 * inside PPTB the host handles sign-in and the tool never sees a token.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DataverseClient } from "../../src/core/ports";

const run = promisify(execFile);

async function azureCliToken(resource: string): Promise<string> {
    const { stdout } = await run("az", ["account", "get-access-token", "--resource", resource, "--query", "accessToken", "-o", "tsv"]);
    return stdout.trim();
}

export function createLiveDataverseClient(environmentUrl: string): DataverseClient {
    const base = environmentUrl.replace(/\/$/, "");
    let token: Promise<string> | null = null;
    return {
        getEnvironment() {
            return Promise.resolve({ name: new URL(base).hostname, url: base });
        },
        async getJson(relativeUrl) {
            token ??= azureCliToken(base);
            const response = await fetch(`${base}/api/data/v9.2/${relativeUrl}`, {
                headers: { Authorization: `Bearer ${await token}`, Accept: "application/json", "OData-Version": "4.0", "OData-MaxVersion": "4.0" },
            });
            const body = (await response.json()) as unknown;
            if (!response.ok) throw new Error(`HTTP ${response.status} for ${relativeUrl}: ${JSON.stringify(body)}`);
            return body;
        },
    };
}
