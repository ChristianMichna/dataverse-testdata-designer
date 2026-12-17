/**
 * Test-only DataverseClient for a live environment. Never shipped with the tool:
 * inside PPTB the host handles sign-in and the tool never sees a token.
 */
import { execFile } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DataverseClient, DataverseWriter } from "../../src/core/ports";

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
    const body = (await response.json()) as TokenResponse;
    if (!response.ok || !body.access_token)
        throw new Error(`Token request failed: ${body.error ?? response.status} ${body.error_description?.split("\r\n")[0] ?? ""}`);
    return body.access_token;
}

/** Public client id of the Azure CLI, which every tenant trusts for interactive Dataverse sign-in. */
const AZURE_CLI_CLIENT_ID = "04b07795-8ddb-461a-bbee-02f9e1bf7b46";

interface TokenResponse {
    access_token?: string;
    refresh_token?: string;
    error?: string;
    error_description?: string;
}

/**
 * The refresh token of a device-code sign-in is kept in the temp folder of this machine (owner-only) so that one
 * confirmation covers every test run of a work session. Delete the file to sign out.
 */
function refreshTokenFile(tenant: string): string {
    return join(tmpdir(), `tdg-live-refresh-${tenant.replace(/[^\w.-]/g, "_")}.txt`);
}

async function redeem(authority: string, params: Record<string, string>): Promise<TokenResponse & { status: number }> {
    const response = await fetch(`${authority}/token`, { method: "POST", body: new URLSearchParams({ client_id: AZURE_CLI_CLIENT_ID, ...params }) });
    return { ...((await response.json()) as TokenResponse), status: response.status };
}

function keep(tenant: string, body: TokenResponse): string {
    if (body.refresh_token) {
        const file = refreshTokenFile(tenant);
        writeFileSync(file, body.refresh_token, { mode: 0o600 });
        chmodSync(file, 0o600);
    }
    return body.access_token ?? "";
}

/**
 * Interactive device-code sign-in: prints a code, the developer confirms it in any browser (MFA works).
 * Later runs on the same machine reuse the refresh token until it expires.
 */
async function deviceCodeToken(resource: string, tenant: string): Promise<string> {
    const authority = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;
    const scope = `${resource}/.default offline_access`;
    const file = refreshTokenFile(tenant);
    if (existsSync(file)) {
        const refreshed = await redeem(authority, { grant_type: "refresh_token", refresh_token: readFileSync(file, "utf8").trim(), scope });
        if (refreshed.access_token) return keep(tenant, refreshed);
    }
    const start = (await (
        await fetch(`${authority}/devicecode`, { method: "POST", body: new URLSearchParams({ client_id: AZURE_CLI_CLIENT_ID, scope }) })
    ).json()) as { device_code: string; message: string; interval: number; expires_in: number };
    console.warn(`\n${start.message}\n`);
    const deadline = Date.now() + start.expires_in * 1000;
    while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, start.interval * 1000));
        const body = await redeem(authority, { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: start.device_code });
        if (body.access_token) return keep(tenant, body);
        if (body.error !== "authorization_pending" && body.error !== "slow_down") throw new Error(`Device sign-in failed: ${body.error ?? body.status}`);
    }
    throw new Error("Device sign-in timed out.");
}

/**
 * DATAVERSE_AUTH=devicecode: interactive device-code sign-in (DATAVERSE_TENANT_ID optional, default "organizations").
 * DATAVERSE_TENANT_ID + DATAVERSE_CLIENT_ID + DATAVERSE_CLIENT_SECRET: test-only app registration.
 * Otherwise: the Azure CLI login.
 */
function acquireToken(resource: string): Promise<string> {
    const { DATAVERSE_AUTH: mode, DATAVERSE_TENANT_ID: tenant, DATAVERSE_CLIENT_ID: clientId, DATAVERSE_CLIENT_SECRET: secret } = process.env;
    if (mode === "devicecode") return deviceCodeToken(resource, tenant || "organizations");
    if (tenant && clientId && secret) return clientCredentialsToken(resource, tenant, clientId, secret);
    return azureCliToken(resource);
}

/** One sign-in per environment and test run, shared by every client the contract suite creates. */
const tokens = new Map<string, Promise<string>>();

/** A Web API request with the environment's token; rejects with the Dataverse error for anything but 2xx. */
async function send(base: string, method: string, relativeUrl: string, body?: unknown): Promise<Response> {
    let token = tokens.get(base);
    if (!token) {
        token = acquireToken(base);
        tokens.set(base, token);
    }
    const response = await fetch(`${base}/api/data/v9.2/${relativeUrl}`, {
        method,
        headers: {
            Authorization: `Bearer ${await token}`,
            Accept: "application/json",
            "Content-Type": "application/json",
            "OData-Version": "4.0",
            "OData-MaxVersion": "4.0",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${method} ${relativeUrl}: ${await response.text()}`);
    return response;
}

export function createLiveDataverseClient(environmentUrl: string): DataverseClient {
    const base = environmentUrl.replace(/\/$/, "");
    return {
        getEnvironment() {
            return Promise.resolve({ name: new URL(base).hostname, url: base });
        },
        async getJson(relativeUrl) {
            return (await send(base, "GET", relativeUrl).then((r) => r.json())) as unknown;
        },
    };
}

/** Writes through the Web API for the write contract, plus a delete so the contract can clean up after itself. */
export function createLiveDataverseWriter(environmentUrl: string): {
    writer: DataverseWriter;
    remove(table: string, id: string): Promise<void>;
    read(table: string, id: string, column: string): Promise<unknown>;
    countWhere(table: string, column: string, value: string): Promise<number>;
    hasTable(table: string): Promise<boolean>;
} {
    const base = environmentUrl.replace(/\/$/, "");
    const entitySets = new Map<string, Promise<string>>();
    const entitySet = (table: string) => {
        let set = entitySets.get(table);
        if (!set) {
            set = send(base, "GET", `EntityDefinitions(LogicalName='${table}')?$select=EntitySetName`)
                .then((r) => r.json())
                .then((body) => (body as { EntitySetName: string }).EntitySetName);
            entitySets.set(table, set);
        }
        return set;
    };
    return {
        writer: {
            async create(table, record) {
                const response = await send(base, "POST", await entitySet(table), record);
                // 204 No Content; the new record's URL is in OData-EntityId: …/accounts(<id>)
                const id = /\(([0-9a-f-]{36})\)$/i.exec(response.headers.get("OData-EntityId") ?? "")?.[1];
                if (!id) throw new Error("Create returned no OData-EntityId.");
                return id;
            },
            async update(table, id, record) {
                await send(base, "PATCH", `${await entitySet(table)}(${id})`, record);
            },
            async delete(table, id) {
                await send(base, "DELETE", `${await entitySet(table)}(${id})`);
            },
            async associate({ table, id, relationship, otherTable, otherId }) {
                // The collection-valued navigation property of a many-to-many relationship is named like the relationship.
                const other = `${base}/api/data/v9.2/${await entitySet(otherTable)}(${otherId})`;
                await send(base, "POST", `${await entitySet(table)}(${id})/${relationship}/$ref`, { "@odata.id": other });
            },
            async execute({ name, bound, parameters }) {
                const path = bound ? `${await entitySet(bound.table)}(${bound.id})/Microsoft.Dynamics.CRM.${name}` : name;
                await send(base, "POST", path, parameters);
            },
            // The Web API actions behind PPTB's createMultiple and updateMultiple: Targets in, Ids out.
            async createMany(table, records) {
                const targets = records.map((record) => ({ "@odata.type": `Microsoft.Dynamics.CRM.${table}`, ...record }));
                const answer = (await send(base, "POST", `${await entitySet(table)}/Microsoft.Dynamics.CRM.CreateMultiple`, { Targets: targets }).then((r) =>
                    r.json(),
                )) as {
                    Ids?: string[];
                };
                if (!answer.Ids) throw new Error("CreateMultiple returned no Ids.");
                return answer.Ids;
            },
            async updateMany(table, records) {
                const targets = records.map((record) => ({ "@odata.type": `Microsoft.Dynamics.CRM.${table}`, ...record }));
                await send(base, "POST", `${await entitySet(table)}/Microsoft.Dynamics.CRM.UpdateMultiple`, { Targets: targets });
            },
        },
        async read(table, id, column) {
            const record = (await send(base, "GET", `${await entitySet(table)}(${id})?$select=${column}`).then((r) => r.json())) as Record<string, unknown>;
            return record[column];
        },
        async countWhere(table, column, value) {
            const filter = encodeURIComponent(`${column} eq '${value.replaceAll("'", "''")}'`);
            const answer = (await send(base, "GET", `${await entitySet(table)}?$select=${column}&$filter=${filter}&$count=true&$top=1`).then((r) =>
                r.json(),
            )) as {
                "@odata.count"?: number;
            };
            return answer["@odata.count"] ?? 0;
        },
        async remove(table, id) {
            await send(base, "DELETE", `${await entitySet(table)}(${id})`);
        },
        async hasTable(table) {
            try {
                await entitySet(table);
                return true;
            } catch (error) {
                if (error instanceof Error && error.message.startsWith("HTTP 404")) return false;
                throw error;
            }
        },
    };
}
