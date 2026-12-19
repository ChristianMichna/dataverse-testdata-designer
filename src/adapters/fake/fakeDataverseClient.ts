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
    "SourceType",
    "DeprecatedVersion",
    "IsValidForForm",
    "IsLogical",
    "MetadataId",
]);

/** Extra properties each derived attribute type declares (a subset of the real service's). */
const DERIVED_ATTRIBUTE_PROPERTIES: Record<string, string[]> = {
    StringAttributeMetadata: ["MaxLength", "Format", "FormatName"],
    MemoAttributeMetadata: ["MaxLength", "Format"],
    IntegerAttributeMetadata: ["MinValue", "MaxValue", "Format"],
    BigIntAttributeMetadata: ["MinValue", "MaxValue"],
    DecimalAttributeMetadata: ["MinValue", "MaxValue", "Precision"],
    DoubleAttributeMetadata: ["MinValue", "MaxValue", "Precision"],
    MoneyAttributeMetadata: ["MinValue", "MaxValue", "Precision", "PrecisionSource"],
    DateTimeAttributeMetadata: ["Format", "DateTimeBehavior"],
    BooleanAttributeMetadata: ["DefaultValue"],
    PicklistAttributeMetadata: ["DefaultFormValue"],
    MultiSelectPicklistAttributeMetadata: ["DefaultFormValue"],
    StateAttributeMetadata: ["DefaultFormValue"],
    StatusAttributeMetadata: ["DefaultFormValue"],
    LookupAttributeMetadata: ["Targets"],
};

/** Properties of EntityMetadata and OneToManyRelationshipMetadata the fake knows. Others are rejected like Dataverse does. */
const ENTITY_PROPERTIES = new Set([
    "MetadataId",
    "LogicalName",
    "SchemaName",
    "DisplayName",
    "EntitySetName",
    "PrimaryIdAttribute",
    "PrimaryNameAttribute",
    "IsCustomEntity",
    "IsActivity",
    "IsIntersect",
    "IsPrivate",
    "ObjectTypeCode",
    "EnforceStateTransitions",
]);
const RELATIONSHIP_PROPERTIES = new Set([
    "MetadataId",
    "SchemaName",
    "ReferencingEntity",
    "ReferencingAttribute",
    "ReferencedEntity",
    "ReferencedAttribute",
    "ReferencingEntityNavigationPropertyName",
    "ReferencedEntityNavigationPropertyName",
]);

const MANY_TO_MANY_PROPERTIES = new Set(["MetadataId", "SchemaName", "Entity1LogicalName", "Entity2LogicalName"]);

/** Navigation properties of attribute types: never returned unless expanded. */
const EXPANDABLE = new Set(["OptionSet", "GlobalOptionSet"]);
const OPTION_SET_PROPERTIES = new Set(["Name", "IsGlobal", "OptionSetType", "Options", "TrueOption", "FalseOption"]);

/** Columns of the two ordinary tables the fake serves besides the metadata: solutions and their components. */
const SOLUTION_PROPERTIES = new Set(["solutionid", "uniquename", "friendlyname", "ismanaged", "isvisible"]);
const SOLUTION_COMPONENT_PROPERTIES = new Set(["solutioncomponentid", "objectid", "componenttype", "_solutionid_value"]);

/** Plug-in steps and workflows, which the run's pre-flight reads to warn about automation on the tables it writes to. */
const PLUGIN_STEP_PROPERTIES = new Set(["name", "stage", "mode", "ishidden", "statecode"]);
const WORKFLOW_PROPERTIES = new Set(["name", "category", "statecode", "primaryentity", "clientdata"]);

interface ParsedQuery {
    select: string[] | null;
    expand: Map<string, string[] | null>;
    /** The raw $filter, only read by the ordinary tables. */
    filter: string | null;
    top: number | null;
}

function parseQuery(query: string): ParsedQuery {
    const parsed: ParsedQuery = { select: null, expand: new Map(), filter: null, top: null };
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
        } else if (key === "$filter") parsed.filter = decodeURIComponent(value);
        else if (key === "$top") {
            parsed.top = Number(value);
            if (!Number.isInteger(parsed.top) || parsed.top < 1) throw new FakeDataverseError(400, `Fake does not support $top=${value}`);
        } else if (!key.startsWith("@")) throw new FakeDataverseError(400, `Fake does not support the query option ${key}`);
        // A parameter alias (@p1) only carries a value for a function; the fake reads it from the URL itself.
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

/** One condition: a column `eq` a boolean, a number, a GUID or a quoted text (quotes doubled inside), then `and` or the end. */
const CONDITION_SOURCE = String.raw`([\w/]+) eq (true|false|\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|'(?:[^']|'')*')(?: and |$)`;

/** Understands what the core sends: conditions on one column each, joined by `and` (read one by one, because a quoted text may contain " and ").  Text compares without regard to case, as Dataverse does. */
function matchesFilter(row: Json, filter: string | null): boolean {
    if (!filter) return true;
    const text = filter.trim();
    const condition = new RegExp(CONDITION_SOURCE, "iy");
    let matches = true;
    while (condition.lastIndex < text.length) {
        const m = condition.exec(text);
        if (!m) throw new FakeDataverseError(400, `Fake does not support the filter '${filter}'`);
        const [, column = "", literal = ""] = m;
        const value = row[column];
        if (value === undefined) throw new FakeDataverseError(400, `Could not find a property named '${column}'.`);
        const wanted = literal.startsWith("'") ? literal.slice(1, -1).replaceAll("''", "'") : literal;
        if (literal === "true" || literal === "false") matches &&= value === (literal === "true");
        else matches &&= typeof value === "string" || typeof value === "number" ? String(value).toLowerCase() === wanted.toLowerCase() : false;
    }
    return matches;
}

/** An ordinary table: only $select and a simple $filter, rows returned with just the selected columns. */
function ordinaryTable(rows: readonly Json[], allowed: ReadonlySet<string>, query: ParsedQuery, expandable: ReadonlySet<string> = new Set()): unknown {
    const unexpandable = [...query.expand.keys()].find((name) => !expandable.has(name));
    if (unexpandable) throw new FakeDataverseError(400, `Fake does not support $expand=${unexpandable} here.`);
    const unknown = query.select?.find((k) => !allowed.has(k));
    if (unknown) throw new FakeDataverseError(400, `Could not find a property named '${unknown}'.`);
    return {
        value: rows
            .filter((row) => matchesFilter(row, query.filter))
            .slice(0, query.top ?? undefined)
            .map((row) => ({
                ...Object.fromEntries((query.select ?? [...allowed]).filter((k) => k in row).map((k) => [k, row[k]])),
                // A single-valued navigation property: the related row, reduced to the selected columns.
                ...Object.fromEntries(
                    [...query.expand].map(([name, columns]) => [
                        name,
                        Object.fromEntries(Object.entries(row[name] as Json).filter(([k]) => !columns || columns.includes(k))),
                    ]),
                ),
            })),
    };
}

function project(item: Json, select: string[] | null, allowed: ReadonlySet<string>, type: string, expand: Map<string, string[] | null>): Json {
    const out: Json = {};
    if (item["@odata.type"]) out["@odata.type"] = item["@odata.type"];
    if ("MetadataId" in item) out.MetadataId = item.MetadataId;
    const keys = select ?? Object.keys(item).filter((k) => !k.startsWith("@") && !EXPANDABLE.has(k));
    for (const key of keys) {
        if (!allowed.has(key)) throw new FakeDataverseError(400, `Could not find a property named '${key}' on type 'Microsoft.Dynamics.CRM.${type}'.`);
        if (key in item) out[key] = item[key];
    }
    for (const [nav, navSelect] of expand) {
        if (!EXPANDABLE.has(nav) || !(nav in item)) throw new FakeDataverseError(400, `Could not find a navigation property named '${nav}'.`);
        const unknown = navSelect?.find((k) => !OPTION_SET_PROPERTIES.has(k));
        if (unknown) throw new FakeDataverseError(400, `Could not find a property named '${unknown}' on type 'Microsoft.Dynamics.CRM.OptionSetMetadataBase'.`);
        const value = item[nav] as Json | null;
        out[nav] = value && navSelect ? Object.fromEntries(navSelect.filter((k) => k in value).map((k) => [k, value[k]])) : value;
    }
    return out;
}

export interface FakeDataverseClient extends DataverseClient {
    /** Every URL requested so far, for tests that care about request counts. */
    readonly requests: string[];
}

/** The records a writer created, so the client can read them back like Dataverse would. */
interface CreatedRows {
    /** The columns of a created record by table and id, or null when there is none. */
    row(table: string, id: string): Json | null;
}

export function createFakeDataverseClient(env: RawEnvironment = demoEnvironment, created?: CreatedRows): FakeDataverseClient {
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
        const cast = /^\/Microsoft\.Dynamics\.CRM\.(\w+)$/.exec(rest);
        if (rest && !cast) throw new FakeDataverseError(400, `Fake does not support Attributes${rest}`);
        const castType = cast?.[1];
        const matching = castType ? attributes.filter((a) => a["@odata.type"] === `#Microsoft.Dynamics.CRM.${castType}`) : attributes;
        if (castType && !(castType in DERIVED_ATTRIBUTE_PROPERTIES)) throw new FakeDataverseError(400, `Fake does not know the type ${castType}`);
        const allowed = new Set([...BASE_ATTRIBUTE_PROPERTIES, ...(castType ? (DERIVED_ATTRIBUTE_PROPERTIES[castType] ?? []) : [])]);
        if (!castType && query.expand.size) throw new FakeDataverseError(400, "Option sets can only be expanded on a derived attribute type.");
        return { value: matching.map((a) => project(a, query.select, allowed, castType ?? "AttributeMetadata", query.expand)) };
    }

    function relationshipsQuery(table: string, direction: "ManyToOne" | "OneToMany", query: ParsedQuery): unknown {
        findTable(table);
        const key = direction === "ManyToOne" ? "ReferencingEntity" : "ReferencedEntity";
        const matching = env.relationships.filter((r) => r[key] === table);
        return { value: matching.map((r) => project(r, query.select, RELATIONSHIP_PROPERTIES, "OneToManyRelationshipMetadata", query.expand)) };
    }

    function manyToManyQuery(table: string, query: ParsedQuery): unknown {
        findTable(table);
        const matching = (env.manyToMany ?? []).filter((r) => r.Entity1LogicalName === table || r.Entity2LogicalName === table);
        return { value: matching.map((r) => project(r, query.select, MANY_TO_MANY_PROPERTIES, "ManyToManyRelationshipMetadata", query.expand)) };
    }

    /** The rows that exist in a table of the environment; the columns are the attributes of the table. */
    function recordsOf(table: string, query: ParsedQuery): unknown {
        const attributes = env.attributes[table] ?? [];
        // A lookup is read as `_<column>_value`, the id of the record it points to.
        const columns = new Set(attributes.flatMap((a) => [String(a.LogicalName), ...("Targets" in a ? [`_${String(a.LogicalName)}_value`] : [])]));
        return ordinaryTable(env.records?.[table] ?? [], columns, query);
    }

    /** One record by its id, as a retrieve with $select answers: the selected columns and the id. */
    function recordById(entitySet: string, id: string, query: ParsedQuery): unknown {
        const table = tables.find((t) => t.EntitySetName === entitySet);
        if (!table) throw new FakeDataverseError(404, `Resource not found for the segment '${entitySet}'.`);
        const name = String(table.LogicalName);
        const row = created?.row(name, id);
        if (!row) throw new FakeDataverseError(404, `${name} With Id = ${id} Does Not Exist`);
        const known = new Set((env.attributes[name] ?? []).map((a) => String(a.LogicalName)));
        const unknown = query.select?.find((k) => !known.has(k));
        if (unknown) throw new FakeDataverseError(400, `Could not find a property named '${unknown}' on type 'Microsoft.Dynamics.CRM.${name}'.`);
        const idColumn = String(table.PrimaryIdAttribute);
        // A column that was asked for by name and holds nothing comes back as null, as Dataverse answers.
        const asked = query.select !== null;
        return { [idColumn]: id, ...Object.fromEntries((query.select ?? [...known]).filter((k) => asked || k in row).map((k) => [k, row[k] ?? null])) };
    }

    /** The unbound function CalculateRollupField: the record with the one rollup column, as it is now (the fake works nothing out). */
    function calculateRollup(relativeUrl: string): unknown {
        const decoded = decodeURIComponent(relativeUrl);
        const target = /@odata\.id"\s*:\s*"(\w+)\(([0-9a-f-]{36})\)"/.exec(decoded);
        const column = /@p2='(\w+)'/.exec(decoded)?.[1];
        if (!target || !column) throw new FakeDataverseError(400, `Fake does not support the URL ${relativeUrl}`);
        return recordById(target[1] ?? "", target[2] ?? "", { select: [column], expand: new Map(), filter: null, top: null });
    }

    function respond(relativeUrl: string): unknown {
        requests.push(relativeUrl);
        const [path = "", queryString = ""] = relativeUrl.split("?");
        const query = parseQuery(queryString);

        const byId = /^(\w+)\(([0-9a-f-]{36})\)$/.exec(path);
        if (byId) return recordById(byId[1] ?? "", byId[2] ?? "", query);
        if (path.startsWith("CalculateRollupField(")) return calculateRollup(relativeUrl);
        if (path === "solutions") return ordinaryTable(env.solutions ?? [], SOLUTION_PROPERTIES, query);
        if (path === "sdkmessageprocessingsteps") return ordinaryTable(env.pluginSteps ?? [], PLUGIN_STEP_PROPERTIES, query, new Set(["sdkmessageid"]));
        if (path === "workflows") return ordinaryTable(env.workflows ?? [], WORKFLOW_PROPERTIES, query);
        if (path === "solutioncomponents") return ordinaryTable(env.solutionComponents ?? [], SOLUTION_COMPONENT_PROPERTIES, query);
        const existing = tables.find((t) => t.EntitySetName === path);
        if (existing) return recordsOf(String(existing.LogicalName), query);
        if (query.filter) throw new FakeDataverseError(400, `Fake does not support $filter on ${path}`);
        if (path === "EntityDefinitions") {
            return { value: tables.map((t) => project(t, query.select, ENTITY_PROPERTIES, "EntityMetadata", new Map())) };
        }
        const m =
            /^EntityDefinitions\(LogicalName='([^']+)'\)(?:\/(Attributes|ManyToOneRelationships|OneToManyRelationships|ManyToManyRelationships)(.*))?$/.exec(
                path,
            );
        if (!m) throw new FakeDataverseError(400, `Fake does not support the URL ${relativeUrl}`);
        const [, table = "", segment, rest = ""] = m;
        if (!segment) return project(findTable(table), query.select, ENTITY_PROPERTIES, "EntityMetadata", new Map());
        if (segment === "Attributes") return attributesQuery(table, rest, query);
        if (rest) throw new FakeDataverseError(400, `Fake does not support ${segment}${rest}`);
        if (segment === "ManyToManyRelationships") return manyToManyQuery(table, query);
        return relationshipsQuery(table, segment === "ManyToOneRelationships" ? "ManyToOne" : "OneToMany", query);
    }

    return {
        requests,
        getEnvironment(): Promise<EnvironmentInfo | null> {
            return Promise.resolve(env.environment && { ...env.environment });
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
