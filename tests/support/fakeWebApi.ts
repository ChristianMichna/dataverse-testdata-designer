import type { TableDetail } from "../../src/core/metadata";
import type { DataverseClient, DataverseWriter } from "../../src/core/ports";

const BASE = "https://fake.crm.dynamics.com";
const API = `${BASE}/api/data/v9.2/`;

export interface FakeWebApi {
    /** What the generated code calls instead of the global `fetch`. */
    fetch: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;
    environmentUrl: string;
    /** Every request as it came in: method, path after /api/data/v9.2/, headers. */
    requests: Array<{ method: string; path: string; headers: Record<string, string> }>;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const failure = (status: number, message: string) => json(status, { error: { code: "0x80040217", message } });

/**
 * The Dataverse Web API over HTTP as far as generated code uses it, answered by the fake client and writer: the same rules the
 * run is tested against, reached through the URLs, headers and bodies a real environment would get.
 */
export function fakeWebApi(client: DataverseClient, writer: DataverseWriter, tables: Readonly<Record<string, TableDetail>>): FakeWebApi {
    const tableOfSet = new Map(Object.values(tables).map((d) => [d.table.entitySetName, d.table.logicalName]));
    const requests: FakeWebApi["requests"] = [];

    async function handle(method: string, path: string, headers: Record<string, string>, body: unknown): Promise<Response> {
        if (!headers.Authorization?.startsWith("Bearer ")) return failure(401, "No token.");
        const own = new Set(["authorization", "accept", "content-type"]);
        const extra = Object.fromEntries(Object.entries(headers).filter(([name]) => !own.has(name.toLowerCase())));
        const sent = Object.keys(extra).length > 0 ? extra : undefined;
        if (method === "GET") return json(200, await client.getJson(path));

        const set = /^(\w+)(?:\(([0-9a-f-]{36})\))?(?:\/(.+))?$/.exec(path);
        const [, name = "", id, rest] = set ?? [];
        const table = tableOfSet.get(name);
        if (method === "POST" && table && !id && !rest) {
            const created = await writer.create(table, body as Record<string, unknown>, sent);
            return new Response(null, { status: 204, headers: { "OData-EntityId": `${API}${name}(${created})` } });
        }
        if (method === "PATCH" && table && id && !rest) {
            await writer.update(table, id, body as Record<string, unknown>, sent);
            return new Response(null, { status: 204 });
        }
        if (method === "DELETE" && table && id && !rest) {
            await writer.delete(table, id, sent);
            return new Response(null, { status: 204 });
        }
        if (method === "POST" && table && id && rest?.endsWith("/$ref")) {
            const target = /\/(\w+)\(([0-9a-f-]{36})\)$/.exec(String((body as Record<string, unknown>)["@odata.id"]));
            const otherTable = tableOfSet.get(target?.[1] ?? "");
            if (!target || !otherTable) return failure(400, "Bad @odata.id.");
            await writer.associate({ table, id, relationship: rest.slice(0, -"/$ref".length), otherTable, otherId: target[2] as string });
            return new Response(null, { status: 204 });
        }
        if (method === "POST" && table && id && rest?.startsWith("Microsoft.Dynamics.CRM.")) {
            await writer.execute(
                { name: rest.slice("Microsoft.Dynamics.CRM.".length), bound: { table, id }, parameters: body as Record<string, unknown> },
                sent,
            );
            return new Response(null, { status: 204 });
        }
        if (method === "POST" && !table && !id && !rest) {
            await writer.execute({ name, parameters: body as Record<string, unknown> }, sent);
            return new Response(null, { status: 204 });
        }
        return failure(404, `Resource not found for the segment '${path}'.`);
    }

    return {
        environmentUrl: BASE,
        requests,
        async fetch(url, init) {
            const path = url.startsWith(API) ? url.slice(API.length) : null;
            const method = init?.method ?? "GET";
            const headers = init?.headers ?? {};
            if (path === null) return failure(404, `Not the Web API of the fake: ${url}`);
            requests.push({ method, path, headers });
            try {
                return await handle(method, path, headers, init?.body ? JSON.parse(init.body) : undefined);
            } catch (error) {
                return failure(400, error instanceof Error ? error.message : String(error));
            }
        },
    };
}
