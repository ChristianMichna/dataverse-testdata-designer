/**
 * In-memory DataverseWriter on the raw demo metadata. It keeps the records it creates and
 * enforces the rules Dataverse enforces for the requests a run sends: known columns,
 * bindings through a navigation property to an existing record of the right entity set,
 * and status reasons that belong to their state. The write contract (tests/contract) runs
 * the same assertions against this fake and a live environment.
 */
import type { DataverseWriter } from "../../core/ports";
import { demoEnvironment, type RawEnvironment } from "./fixtures/demoEnvironment";

type Json = Record<string, unknown>;

interface FakeRecord {
    table: string;
    values: Json;
    state: number;
    reason: number | null;
}

interface FakeRequest {
    method: "create" | "update";
    table: string;
    values: Json;
}

export interface FakeDataverseWriter extends DataverseWriter {
    /** Created records by id. */
    readonly records: Map<string, FakeRecord>;
    /** Every request in the order it arrived, rejected ones included. */
    readonly requests: FakeRequest[];
    /** Rejects the next request of this kind on the table with the message, like a plug-in or a lock would. */
    failNext(table: string, message: string, method?: FakeRequest["method"]): void;
    /** Keeps every create waiting until the returned release function is called, like a slow environment. */
    hold(): () => void;
}

const BIND = "@odata.bind";
const EDM_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EDM_DATE_TIME_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** The state a new record starts in. */
const INITIAL_STATE = 0;

export function createFakeDataverseWriter(env: RawEnvironment = demoEnvironment): FakeDataverseWriter {
    const records = new Map<string, FakeRecord>();
    const requests: FakeRequest[] = [];
    const failures: Array<{ table: string; message: string; method: FakeRequest["method"] }> = [];
    let counter = 0;
    let held: Promise<void> = Promise.resolve();

    const attributes = (table: string) => {
        const list = env.attributes[table];
        if (!list) throw new Error(`Could not find an entity with LogicalName '${table}'.`);
        return list;
    };

    /** The state a status reason belongs to, or undefined when the table has no such reason. */
    const stateOf = (table: string, reason: number) => {
        const status = attributes(table).find((a) => a.LogicalName === "statuscode") as
            { OptionSet?: { Options: Array<{ Value: number; State: number }> } } | undefined;
        return status?.OptionSet?.Options.find((o) => o.Value === reason)?.State;
    };

    function checkBinding(table: string, key: string, value: unknown) {
        const nav = key.slice(0, -BIND.length);
        const relationship = env.relationships.find((r) => r.ReferencingEntity === table && r.ReferencingEntityNavigationPropertyName === nav);
        if (!relationship) throw new Error(`An undeclared property '${nav}' which only has property annotations in the payload was found.`);
        const target = env.entityDefinitions.find((t) => t.LogicalName === relationship.ReferencedEntity);
        const m = /^\/(\w+)\(([0-9a-f-]{36})\)$/.exec(String(value));
        if (!m || m[1] !== target?.EntitySetName)
            throw new Error(`The binding '${String(value)}' does not point to the entity set of ${String(relationship.ReferencedEntity)}.`);
        const record = records.get(m[2] ?? "");
        if (record?.table !== relationship.ReferencedEntity) throw new Error(`${String(relationship.ReferencedEntity)} With Id = ${m[2] ?? ""} Does Not Exist`);
    }

    /** DateOnly behaviour is Edm.Date, every other date column Edm.DateTimeOffset. */
    function checkDate(attribute: Json, value: unknown) {
        const dateOnly = (attribute.DateTimeBehavior as { Value: string }).Value === "DateOnly";
        const pattern = dateOnly ? EDM_DATE : EDM_DATE_TIME_OFFSET;
        if (typeof value !== "string" || !pattern.test(value)) {
            throw new Error(`Cannot convert the literal '${String(value)}' to the expected type '${dateOnly ? "Edm.Date" : "Edm.DateTimeOffset"}'.`);
        }
    }

    function checkValues(table: string, values: Json) {
        const known = new Map(attributes(table).map((a) => [a.LogicalName, a]));
        for (const [key, value] of Object.entries(values)) {
            if (key.endsWith(BIND)) {
                checkBinding(table, key, value);
                continue;
            }
            const attribute = known.get(key);
            if (!attribute) throw new Error(`Invalid property '${key}' was found in entity 'Microsoft.Dynamics.CRM.${table}'.`);
            if (attribute.AttributeType === "DateTime") checkDate(attribute, value);
        }
    }

    function checkStatus(table: string, state: number, reason: unknown) {
        if (typeof reason === "number" && stateOf(table, reason) !== state)
            throw new Error(`${String(reason)} is not a valid status code for state code ${String(state)} on ${table}.`);
    }

    function receive(method: FakeRequest["method"], table: string, values: Json) {
        requests.push({ method, table, values });
        const failure = failures.findIndex((f) => f.table === table && f.method === method);
        if (failure >= 0) throw new Error(failures.splice(failure, 1)[0]?.message);
        checkValues(table, values);
    }

    return {
        records,
        requests,
        failNext(table, message, method = "create") {
            failures.push({ table, message, method });
        },
        hold() {
            let release = () => {};
            held = new Promise((resolve) => (release = resolve));
            return release;
        },
        async create(table, values) {
            await held;
            receive("create", table, values);
            const state = typeof values.statecode === "number" ? values.statecode : INITIAL_STATE;
            checkStatus(table, state, values.statuscode);
            const id = `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
            records.set(id, { table, values, state, reason: typeof values.statuscode === "number" ? values.statuscode : null });
            return id;
        },
        async update(table, id, values) {
            await Promise.resolve();
            receive("update", table, values);
            const record = records.get(id);
            if (record?.table !== table) throw new Error(`${table} With Id = ${id} Does Not Exist`);
            const state = typeof values.statecode === "number" ? values.statecode : record.state;
            checkStatus(table, state, values.statuscode);
            const reason = typeof values.statuscode === "number" ? values.statuscode : record.reason;
            records.set(id, { ...record, values: { ...record.values, ...values }, state, reason });
        },
    };
}
