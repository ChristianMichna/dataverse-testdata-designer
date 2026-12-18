/**
 * The collection file: what users export, share and import. Stable JSON so that files diff
 * well. parseCollection checks the shape and the plan rules strictly and names the first problem
 * it finds: a code for the user and a technical detail with the path in the file.
 */
import { isLogicalName } from "../metadata";
import { brokenPlanRule, MAX_COUNT, MAX_SCALE, MIN_COUNT } from "./commands";
import {
    DATA_LOCALES,
    DEFAULT_LOCALE,
    FAKER_CATEGORIES,
    MAX_POOL,
    FILE_FORMATS,
    isFakerCategory,
    isFileFormat,
    type Collection,
    type ExistingPool,
    type ExistingRecord,
    type FieldSetting,
    type FixedValue,
    type ListItem,
    type PlanAssociation,
    type PlanEdge,
    type PlanNode,
    type Scenario,
    type TargetStatus,
} from "./model";

export function createCollection(name: string, scenarios: Scenario[]): Collection {
    return { format: "tdg-collection", version: 1, name, scenarios };
}

/** A name as a file name (without extension): no characters that file systems refuse, no trailing dots or spaces, not a reserved Windows name, not empty, not endless. */
export function safeFileName(name: string): string {
    const cleaned = name
        .replace(/[\\/:*?"<>|]+/g, "-")
        // eslint-disable-next-line no-control-regex -- control characters are exactly what a file name must not hold
        .replace(/[\u0000-\u001f]+/g, "-")
        .replace(/[. ]+$/, "")
        .slice(0, 100)
        .trim();
    const base = cleaned === "" ? "plan" : cleaned;
    return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(base) ? `${base}-` : base;
}

/** The file name of an exported collection: its name without characters that file systems refuse. */
export function collectionFileName(name: string): string {
    return `${safeFileName(name)}.tdg.json`;
}

export function serializeCollection(collection: Collection): string {
    return `${JSON.stringify(collection, null, 2)}\n`;
}

export type ImportError = "invalid-json" | "wrong-format" | "unsupported-version" | "invalid-content";

export type ParseResult = { ok: true; collection: Collection } | { ok: false; error: ImportError; detail: string };

class ShapeError extends Error {
    constructor(
        message: string,
        readonly code: ImportError = "invalid-content",
    ) {
        super(message);
    }
}

type Json = Record<string, unknown>;

function object(value: unknown, path: string): Json {
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new ShapeError(`${path} must be an object`);
    return value as Json;
}

function text(record: Json, key: string, path: string): string {
    const value = record[key];
    if (typeof value !== "string" || value === "") throw new ShapeError(`${path}.${key} must be a non-empty string`);
    return value;
}

function logicalName(record: Json, key: string, path: string, kind: "table" | "column" | "relationship"): string {
    const value = text(record, key, path);
    if (!isLogicalName(value)) throw new ShapeError(`${path}.${key} must be a ${kind} logical name (letters, digits and _)`);
    return value;
}

function finite(record: Json, key: string, path: string): number {
    const value = record[key];
    if (typeof value !== "number" || !Number.isFinite(value)) throw new ShapeError(`${path}.${key} must be a number`);
    return value;
}

function list(record: Json, key: string, path: string): unknown[] {
    const value = record[key];
    if (!Array.isArray(value)) throw new ShapeError(`${path}.${key} must be a list`);
    return value;
}

function whole(record: Json, key: string, path: string): number {
    const value = finite(record, key, path);
    if (!Number.isInteger(value)) throw new ShapeError(`${path}.${key} must be a whole number`);
    return value;
}

const isFixed = (value: unknown): value is FixedValue =>
    typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));

function readItem(value: unknown, path: string): ListItem {
    const item = object(value, path);
    if (!isFixed(item.value)) throw new ShapeError(`${path}.value must be a text, number or true/false`);
    // A weight is optional in a file written by hand.
    const weight = item.weight === undefined ? 1 : finite(item, "weight", path);
    if (weight <= 0) throw new ShapeError(`${path}.weight must be greater than 0`);
    return { value: item.value, weight };
}

/** An optional yes/no flag of a setting; absent and false are the same. */
function readFlag(record: Json, key: string, path: string): boolean {
    const flag = record[key];
    if (flag !== undefined && typeof flag !== "boolean") throw new ShapeError(`${path}.${key} must be true or false`);
    return flag === true;
}

function readEnd(record: Json, key: string, path: string): string | number {
    const end = record[key];
    if (typeof end !== "string" && !(typeof end === "number" && Number.isFinite(end))) throw new ShapeError(`${path}.${key} must be a number or a date`);
    return end;
}

function readField(value: unknown, path: string): FieldSetting {
    const field = object(value, path);
    switch (field.kind) {
        case "pattern":
            return { kind: "pattern", pattern: text(field, "pattern", path) };
        case "generated":
            return { kind: "generated" };
        case "list": {
            if (!Array.isArray(field.items)) throw new ShapeError(`${path}.items must be a list`);
            return { kind: "list", items: field.items.map((item: unknown, index) => readItem(item, `${path}.items[${String(index)}]`)) };
        }
        case "sequence":
            return { kind: "sequence", start: finite(field, "start", path), step: finite(field, "step", path) };
        case "range":
            return {
                kind: "range",
                min: readEnd(field, "min", path),
                max: readEnd(field, "max", path),
                ...(readFlag(field, "spread", path) ? { spread: true as const } : {}),
                ...(readFlag(field, "weekdays", path) ? { weekdays: true as const } : {}),
            };
        case "faker": {
            const category = text(field, "category", path);
            if (!isFakerCategory(category)) throw new ShapeError(`${path}.category must be one of ${FAKER_CATEGORIES.join(", ")}`);
            return { kind: "faker", category };
        }
        case "file": {
            const format = text(field, "format", path);
            if (!isFileFormat(format)) throw new ShapeError(`${path}.format must be one of ${FILE_FORMATS.join(", ")}`);
            return { kind: "file", format };
        }
        case "fixed":
            if (!isFixed(field.value)) throw new ShapeError(`${path}.value must be a text, number or true/false`);
            return { kind: "fixed", value: field.value };
        default:
            throw new ShapeError(`${path}.kind must be "fixed", "pattern", "list", "sequence", "range", "faker", "file" or "generated"`);
    }
}

/** Files written before fields and status existed have neither; both default to "nothing chosen". */
function readFields(value: unknown, path: string): Record<string, FieldSetting> {
    if (value === undefined) return {};
    return Object.fromEntries(Object.entries(object(value, path)).map(([column, field]) => [column, readField(field, `${path}.${column}`)]));
}

function readStatus(value: unknown, path: string): TargetStatus | null {
    if (value === undefined || value === null) return null;
    const status = object(value, path);
    return { state: whole(status, "state", path), reason: whole(status, "reason", path) };
}

function readExisting(value: unknown, path: string): ExistingRecord | undefined {
    if (value === undefined) return undefined;
    const existing = object(value, path);
    // An AI may leave a part out; a file written by the tool always has both.
    const column = existing.column ?? null;
    const found = existing.value ?? null;
    if (column !== null && (typeof column !== "string" || !isLogicalName(column))) throw new ShapeError(`${path}.column must be a column logical name or null`);
    if (found !== null && typeof found !== "string" && typeof found !== "boolean" && !(typeof found === "number" && Number.isFinite(found))) {
        throw new ShapeError(`${path}.value must be a text, number, true/false or null`);
    }
    const pool = readPool(existing.pool, `${path}.pool`);
    return { column, value: found, ...(pool ? { pool } : {}) };
}

function readPool(value: unknown, path: string): ExistingPool | undefined {
    if (value === undefined) return undefined;
    const pool = object(value, path);
    const size = whole(pool, "size", path);
    if (size < 2 || size > MAX_POOL) throw new ShapeError(`${path}.size must be a whole number from 2 to ${MAX_POOL}`);
    if (pool.order !== "turn" && pool.order !== "random") throw new ShapeError(`${path}.order must be "turn" or "random"`);
    return { size, order: pool.order };
}

function readNode(value: unknown, path: string): PlanNode {
    const node = object(value, path);
    const position = object(node.position, `${path}.position`);
    const alias = node.alias ?? null;
    if (alias !== null && typeof alias !== "string") throw new ShapeError(`${path}.alias must be a string or null`);
    const count = finite(node, "count", path);
    if (!Number.isInteger(count) || count < MIN_COUNT || count > MAX_COUNT) {
        throw new ShapeError(`${path}.count must be a whole number from ${MIN_COUNT} to ${MAX_COUNT}`);
    }
    const existing = readExisting(node.existing, `${path}.existing`);
    return {
        id: text(node, "id", path),
        table: logicalName(node, "table", path, "table"),
        alias: alias?.trim() || null,
        count,
        position: { x: finite(position, "x", `${path}.position`), y: finite(position, "y", `${path}.position`) },
        fields: readFields(node.fields, `${path}.fields`),
        status: readStatus(node.status, `${path}.status`),
        ...(existing ? { existing } : {}),
        // Optional: files from before "Tidy up" have none.
        ...(node.placedByHand === true ? { placedByHand: true as const } : {}),
    };
}

function readEdge(value: unknown, path: string, nodeIds: ReadonlySet<string>): PlanEdge {
    const edge = object(value, path);
    const mode = edge.mode;
    if (mode !== "perParent" && mode !== "assign") throw new ShapeError(`${path}.mode must be "perParent" or "assign"`);
    const result: PlanEdge = {
        id: text(edge, "id", path),
        from: text(edge, "from", path),
        to: text(edge, "to", path),
        column: logicalName(edge, "column", path, "column"),
        targetTable: logicalName(edge, "targetTable", path, "table"),
        mode,
    };
    for (const end of [result.from, result.to]) if (!nodeIds.has(end)) throw new ShapeError(`${path} points to the unknown node "${end}"`);
    return result;
}

function readAssociation(value: unknown, path: string, nodeIds: ReadonlySet<string>): PlanAssociation {
    const link = object(value, path);
    const mode = link.mode ?? "all";
    if (mode !== "all" && mode !== "turn") throw new ShapeError(`${path}.mode must be "all" or "turn"`);
    const result: PlanAssociation = {
        id: text(link, "id", path),
        from: text(link, "from", path),
        to: text(link, "to", path),
        relationship: logicalName(link, "relationship", path, "relationship"),
        mode,
    };
    for (const end of [result.from, result.to]) if (!nodeIds.has(end)) throw new ShapeError(`${path} points to the unknown node "${end}"`);
    if (result.from === result.to) throw new ShapeError(`${path} links a node to itself`);
    return result;
}

/** Language, scale and edge cases are optional; files written before they existed have neither. */
function readOptions(scenario: Json, path: string): Pick<Scenario, "locale" | "scale" | "edgeCases"> {
    const options: Pick<Scenario, "locale" | "scale" | "edgeCases"> = {};
    if (scenario.locale !== undefined) {
        const locale = DATA_LOCALES.find((l) => l === scenario.locale);
        if (!locale) throw new ShapeError(`${path}.locale must be one of ${DATA_LOCALES.join(", ")}`);
        if (locale !== DEFAULT_LOCALE) options.locale = locale;
    }
    if (scenario.scale !== undefined) {
        const scale = whole(scenario, "scale", path);
        if (scale < 1 || scale > MAX_SCALE) throw new ShapeError(`${path}.scale must be a whole number from 1 to ${MAX_SCALE}`);
        if (scale !== 1) options.scale = scale;
    }
    if (scenario.edgeCases !== undefined) {
        if (typeof scenario.edgeCases !== "boolean") throw new ShapeError(`${path}.edgeCases must be true or false`);
        if (scenario.edgeCases) options.edgeCases = true;
    }
    return options;
}

function readScenario(value: unknown, path: string): Scenario {
    const scenario = object(value, path);
    const nodes = list(scenario, "nodes", path).map((n, i) => readNode(n, `${path}.nodes[${i}]`));
    const ids = new Set(nodes.map((n) => n.id));
    if (ids.size !== nodes.length) throw new ShapeError(`${path}.nodes has duplicate ids`);
    const edges = list(scenario, "edges", path).map((e, i) => readEdge(e, `${path}.edges[${i}]`, ids));
    const bound = new Set(edges.map((e) => `${e.from}/${e.column}`));
    if (bound.size !== edges.length) throw new ShapeError(`${path}.edges binds a lookup column twice`);
    const links =
        scenario.associations === undefined ? [] : list(scenario, "associations", path).map((a, i) => readAssociation(a, `${path}.associations[${i}]`, ids));
    if (new Set(links.map((a) => a.id)).size !== links.length) throw new ShapeError(`${path}.associations has duplicate ids`);
    const result: Scenario = {
        id: text(scenario, "id", path),
        name: text(scenario, "name", path),
        nodes,
        edges,
        ...readOptions(scenario, path),
        ...(links.length > 0 ? { associations: links } : {}),
    };
    const broken = brokenPlanRule(result);
    if (broken) throw new ShapeError(`${path}: ${broken}`);
    return result;
}

export function parseCollection(json: string): ParseResult {
    let data: unknown;
    try {
        data = JSON.parse(json);
    } catch (error) {
        return { ok: false, error: "invalid-json", detail: (error as Error).message };
    }
    return readCollection(data);
}

/** The same checks on a value that is already parsed, e.g. a collection kept in the library. */
export function readCollection(data: unknown): ParseResult {
    try {
        const root = object(data, "collection");
        if (root.format !== "tdg-collection") throw new ShapeError('collection.format must be "tdg-collection"', "wrong-format");
        if (root.version !== 1) throw new ShapeError(`collection.version ${String(root.version)} is not supported`, "unsupported-version");
        const scenarios = list(root, "scenarios", "collection").map((s, i) => readScenario(s, `collection.scenarios[${i}]`));
        if (scenarios.length === 0) throw new ShapeError("collection.scenarios must not be empty");
        return { ok: true, collection: createCollection(text(root, "name", "collection"), scenarios) };
    } catch (error) {
        if (error instanceof ShapeError) return { ok: false, error: error.code, detail: error.message };
        throw error;
    }
}
