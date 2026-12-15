/**
 * In-memory DataverseClient that answers the Web API metadata URLs the core sends,
 * from raw fixtures. It implements just enough OData to behave like the real service
 * for those URLs: $select, derived-type casts, $expand of option sets, single entities
 * and the errors Dataverse returns. Anything it does not understand fails loudly, so
 * a new query in the core cannot pass tests against a fake that silently ignores it.
 *
 * The contract suite (tests/contract) runs the same assertions against this fake and a
 * live environment.
 */
import type { DataverseClient, EnvironmentInfo } from "../../core/ports";
import { demoEnvironment, type RawEnvironment } from "./fixtures/demoEnvironment";

type Json = Record<string, unknown>;

class FakeDataverseError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = "FakeDataverseError";
    }
}

/** Properties declared on AttributeMetadata itself; derived types need a cast to select more. */
const BASE_ATTRIBUTE_PROPERTIES = new Set([
    "LogicalName",
    "SchemaName",
    "DisplayName",
    "AttributeType",
    "AttributeTypeName",
    "RequiredLevel",
    "IsValidForCreate",
    "IsValidForUpdate",
    "IsPrimaryId",
    "IsPrimaryName",
    "IsCustomAttribute",
    "AttributeOf",
    "IsLogical",
    "MetadataId",
]);

/** Navigation properties of attribute types: never returned unless expanded. */
const EXPANDABLE = new Set(["OptionSet", "GlobalOptionSet"]);

interface ParsedQuery {
    select: string[] | null;
    expand: Map<string, string[] | null>;
}

function parseQuery(query: string): ParsedQuery {
    const parsed: ParsedQuery = { select: null, expand: new Map() };
    if (!query) return parsed;
    // Split on & that are not inside parentheses.
    const parts: string[] = [];
    let depth = 0;
    let current = "";
    for (const ch of query) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "&" && depth === 0) {
            parts.push(current);
            current = "";
        } else current += ch;
    }
    if (current) parts.push(current);

    for (const part of parts) {
        const key = part.slice(0, part.indexOf("="));
        const value = part.slice(part.indexOf("=") + 1);
        if (key === "$select") parsed.select = value.split(",").map((s) => s.trim());
        else if (key === "$expand") {
            for (const item of splitTopLevel(value)) {
                const m = /^(\w+)(?:\(\$select=([^)]*)\))?$/.exec(item.trim());
                if (!m) throw new FakeDataverseError(400, `Fake does not support $expand=${item}`);
                parsed.expand.set(m[1] ?? "", m[2] ? m[2].split(",") : null);
            }
        } else throw new FakeDataverseError(400, `Fake does not support the query option ${key}`);
    }
    return parsed;
}

function splitTopLevel(value: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let current = "";
    for (const ch of value) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) {
            out.push(current);
            current = "";
        } else current += ch;
    }
    if (current) out.push(current);
    return out;
}

function project(item: Json, select: string[] | null, allowed: (key: string) => boolean, expand: Map<string, string[] | null>): Json {
    const out: Json = {};
    if (item["@odata.type"]) out["@odata.type"] = item["@odata.type"];
    if ("MetadataId" in item) out.MetadataId = item.MetadataId;
    const keys = select ?? Object.keys(item).filter((k) => !k.startsWith("@") && !EXPANDABLE.has(k));
    for (const key of keys) {
        if (!allowed(key)) throw new FakeDataverseError(400, `Could not find a property named '${key}' on type 'Microsoft.Dynamics.CRM.AttributeMetadata'.`);
        if (key in item) out[key] = item[key];
    }
    for (const [nav, navSelect] of expand) {
        if (!EXPANDABLE.has(nav) || !(nav in item)) throw new FakeDataverseError(400, `Could not find a navigation property named '${nav}'.`);
        const value = item[nav] as Json | null;
        out[nav] = value && navSelect ? Object.fromEntries(navSelect.map((k) => [k, value[k]])) : value;
    }
    return out;
}

export interface FakeDataverseClient extends DataverseClient {
    /** Every URL requested so far, for tests that care about request counts. */
    readonly requests: string[];
}

export function createFakeDataverseClient(env: RawEnvironment = demoEnvironment): FakeDataverseClient {
    const requests: string[] = [];
    const tables = env.entityDefinitions;
    const findTable = (name: string): Json => {
        const table = tables.find((t) => t.LogicalName === name);
        if (!table) throw new FakeDataverseError(404, `Could not find an entity with LogicalName '${name}'.`);
        return table;
    };

    function attributesQuery(table: string, rest: string, query: ParsedQuery): unknown {
        findTable(table);
        const attributes = env.attributes[table] ?? [];
        const single = /^\(LogicalName='([^']+)'\)(?:\/(.*))?$/.exec(rest);
        if (single) {
            const attr = attributes.find((a) => a.LogicalName === single[1]);
            if (!attr) throw new FakeDataverseError(404, `Could not find an attribute with LogicalName '${single[1]}'.`);
            if (single[2]) throw new FakeDataverseError(400, `Fake does not support Attributes(...)/${single[2]}`);
            return project(attr, query.select, () => true, query.expand);
        }
        const cast = /^\/Microsoft\.Dynamics\.CRM\.(\w+)$/.exec(rest);
        if (rest && !cast) throw new FakeDataverseError(400, `Fake does not support Attributes${rest}`);
        const castType = cast?.[1];
        const matching = castType ? attributes.filter((a) => a["@odata.type"] === `#Microsoft.Dynamics.CRM.${castType}`) : attributes;
        const allowed = castType ? () => true : (k: string) => BASE_ATTRIBUTE_PROPERTIES.has(k);
        if (!castType && query.expand.size) throw new FakeDataverseError(400, "Option sets can only be expanded on a derived attribute type.");
        return { value: matching.map((a) => project(a, query.select, allowed, query.expand)) };
    }

    function relationshipsQuery(table: string, direction: "ManyToOne" | "OneToMany", query: ParsedQuery): unknown {
        findTable(table);
        const key = direction === "ManyToOne" ? "ReferencingEntity" : "ReferencedEntity";
        const matching = env.relationships.filter((r) => r[key] === table);
        return { value: matching.map((r) => project(r, query.select, () => true, query.expand)) };
    }

    function respond(relativeUrl: string): unknown {
        requests.push(relativeUrl);
        const [path = "", queryString = ""] = relativeUrl.split("?");
        const query = parseQuery(queryString);

        if (path === "EntityDefinitions") {
            return { value: tables.map((t) => project(t, query.select, () => true, new Map())) };
        }
        const m = /^EntityDefinitions\(LogicalName='([^']+)'\)(?:\/(Attributes|ManyToOneRelationships|OneToManyRelationships)(.*))?$/.exec(path);
        if (!m) throw new FakeDataverseError(400, `Fake does not support the URL ${relativeUrl}`);
        const [, table = "", segment, rest = ""] = m;
        if (!segment) return project(findTable(table), query.select, () => true, new Map());
        if (segment === "Attributes") return attributesQuery(table, rest, query);
        if (rest) throw new FakeDataverseError(400, `Fake does not support ${segment}${rest}`);
        return relationshipsQuery(table, segment === "ManyToOneRelationships" ? "ManyToOne" : "OneToMany", query);
    }

    return {
        requests,
        getEnvironment(): Promise<EnvironmentInfo> {
            return Promise.resolve({ ...env.environment });
        },
        getJson(relativeUrl: string): Promise<unknown> {
            try {
                return Promise.resolve(respond(relativeUrl));
            } catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error(String(error)));
            }
        },
    };
}
