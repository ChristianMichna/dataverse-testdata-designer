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

/** Client credentials of a test-only app registration (Dataverse application user). Never logged. */
async function clientCredentialsToken(resource: string, tenant: string, clientId: string, clientSecret: string): Promise<string> {
    const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret, scope: `${resource}/.default` }),
    });
    const body = (await response.json()) as { access_token?: string; error?: string; error_description?: string };
    if (!response.ok || !body.access_token)
        throw new Error(`Token request failed: ${body.error ?? response.status} ${body.error_description?.split("\r\n")[0] ?? ""}`);
    return body.access_token;
}

/** Uses DATAVERSE_TENANT_ID, DATAVERSE_CLIENT_ID and DATAVERSE_CLIENT_SECRET when all are set, otherwise the Azure CLI login. */
function acquireToken(resource: string): Promise<string> {
    const { DATAVERSE_TENANT_ID: tenant, DATAVERSE_CLIENT_ID: clientId, DATAVERSE_CLIENT_SECRET: secret } = process.env;
    if (tenant && clientId && secret) return clientCredentialsToken(resource, tenant, clientId, secret);
    return azureCliToken(resource);
}

export function createLiveDataverseClient(environmentUrl: string): DataverseClient {
    const base = environmentUrl.replace(/\/$/, "");
    let token: Promise<string> | null = null;
    return {
        getEnvironment() {
            return Promise.resolve({ name: new URL(base).hostname, url: base });
        },
        async getJson(relativeUrl) {
            token ??= acquireToken(base);
            const response = await fetch(`${base}/api/data/v9.2/${relativeUrl}`, {
                headers: { Authorization: `Bearer ${await token}`, Accept: "application/json", "OData-Version": "4.0", "OData-MaxVersion": "4.0" },
            });
            const body = (await response.json()) as unknown;
            if (!response.ok) throw new Error(`HTTP ${response.status} for ${relativeUrl}: ${JSON.stringify(body)}`);
            return body;
        },
    };
}
