import type { DataverseClient } from "../ports";
import { TABLE_SELECT, toTableSummary } from "./catalog";
import type { ChoiceOption, ColumnInfo, LookupInfo, ManyToManyInfo, ReferencingLookup, RequiredLevel, StateOption, StatusOption, TableDetail } from "./model";
import { isLogicalName } from "./names";
import { bool, collection, entity, enumValue, num, numOrNull, labelReader, str, strOrNull, type LabelReader, type Raw } from "./raw";

const BASE_PROPERTIES = [
    "LogicalName",
    "SchemaName",
    "DeprecatedVersion",
    "DisplayName",
    "AttributeTypeName",
    "RequiredLevel",
    "IsValidForCreate",
    "IsValidForForm",
    "IsValidForUpdate",
    "IsPrimaryId",
    "IsPrimaryName",
    "IsCustomAttribute",
    "AttributeOf",
    "SourceType",
];

const REL_PROPERTIES = [
    "SchemaName",
    "ReferencingEntity",
    "ReferencingAttribute",
    "ReferencedEntity",
    "ReferencedAttribute",
    "ReferencingEntityNavigationPropertyName",
];

const M2M_PROPERTIES = ["SchemaName", "Entity1LogicalName", "Entity2LogicalName"];

/** Derived attribute types and the extra properties we need from each. */
const TYPED_QUERIES = {
    StringAttributeMetadata: "$select=LogicalName,MaxLength,Format",
    MemoAttributeMetadata: "$select=LogicalName,MaxLength",
    IntegerAttributeMetadata: "$select=LogicalName,MinValue,MaxValue,Format",
    BigIntAttributeMetadata: "$select=LogicalName,MinValue,MaxValue",
    DecimalAttributeMetadata: "$select=LogicalName,MinValue,MaxValue,Precision",
    DoubleAttributeMetadata: "$select=LogicalName,MinValue,MaxValue,Precision",
    MoneyAttributeMetadata: "$select=LogicalName,MinValue,MaxValue,Precision",
    DateTimeAttributeMetadata: "$select=LogicalName,Format,DateTimeBehavior",
    BooleanAttributeMetadata: "$select=LogicalName&$expand=OptionSet($select=TrueOption,FalseOption)",
    PicklistAttributeMetadata: "$select=LogicalName&$expand=OptionSet($select=Options),GlobalOptionSet($select=Options)",
    MultiSelectPicklistAttributeMetadata: "$select=LogicalName&$expand=OptionSet($select=Options),GlobalOptionSet($select=Options)",
    StateAttributeMetadata: "$select=LogicalName&$expand=OptionSet($select=Options)",
    StatusAttributeMetadata: "$select=LogicalName&$expand=OptionSet($select=Options)",
    LookupAttributeMetadata: "$select=LogicalName,Targets",
} as const;

type TypedName = keyof typeof TYPED_QUERIES;

/** SourceType of an attribute: 0 a column that holds what was written to it, 1 calculated, 2 rollup, 3 a formula column (Power Fx; counted as calculated, not checked live). */
const COMPUTED: Record<number, "calculated" | "rollup"> = { 1: "calculated", 2: "rollup", 3: "calculated" };

const TYPE_BY_NAME: Record<string, ColumnInfo["type"]> = {
    StringType: "text",
    MemoType: "memo",
    IntegerType: "integer",
    BigIntType: "bigint",
    DecimalType: "decimal",
    DoubleType: "double",
    MoneyType: "money",
    BooleanType: "boolean",
    DateTimeType: "datetime",
    PicklistType: "choice",
    MultiSelectPicklistType: "choices",
    StateType: "state",
    StatusType: "status",
    LookupType: "lookup",
    CustomerType: "customer",
    OwnerType: "owner",
    UniqueidentifierType: "uniqueidentifier",
    ImageType: "image",
};

const REQUIRED: Record<string, RequiredLevel> = { None: "none", Recommended: "recommended", ApplicationRequired: "required", SystemRequired: "system" };

function tableUrl(table: string): string {
    if (!isLogicalName(table)) throw new Error(`"${table}" is not a valid table name.`);
    return `EntityDefinitions(LogicalName='${table}')`;
}

function readOptions(read: LabelReader, raw: Raw | undefined): ChoiceOption[] {
    const fromSet = (set: unknown) => (set as { Options?: Raw[] } | null)?.Options ?? [];
    const list = fromSet(raw?.OptionSet).length ? fromSet(raw?.OptionSet) : fromSet(raw?.GlobalOptionSet);
    return list.map((o) => ({ value: num(o, "Value", 0), label: read(o.Label, String(o.Value)) }));
}

/** TransitionData is an XML list: <allowedtransition sourcestatusid="1" tostatusid="2" />. */
function readTransitions(data: unknown): number[] | null {
    if (typeof data !== "string" || !data.trim()) return null;
    return [...data.matchAll(/tostatusid="(\d+)"/g)].map((m) => Number(m[1]));
}

function readStatusOptions(read: LabelReader, raw: Raw | undefined): StatusOption[] {
    const list = (raw?.OptionSet as { Options?: Raw[] } | null)?.Options ?? [];
    return list.map((o) => ({
        value: num(o, "Value", 0),
        label: read(o.Label, String(o.Value)),
        state: num(o, "State", 0),
        transitions: readTransitions(o.TransitionData),
    }));
}

function readStateOptions(read: LabelReader, raw: Raw | undefined): StateOption[] {
    const list = (raw?.OptionSet as { Options?: Raw[] } | null)?.Options ?? [];
    return list.map((o) => ({ value: num(o, "Value", 0), label: read(o.Label, String(o.Value)), defaultReason: numOrNull(o, "DefaultStatus") }));
}

function readBooleanOption(read: LabelReader, raw: Raw | undefined, key: "TrueOption" | "FalseOption"): ChoiceOption {
    const option = ((raw?.OptionSet as Raw | null)?.[key] ?? {}) as Raw;
    const value = num(option, "Value", key === "TrueOption" ? 1 : 0);
    return { value, label: read(option.Label, String(value)) };
}

function toColumn(read: LabelReader, base: Raw, typed: Raw | undefined): ColumnInfo {
    const logicalName = str(base, "LogicalName");
    const rawType = enumValue(base, "AttributeTypeName");
    const common = {
        logicalName,
        schemaName: str(base, "SchemaName") || logicalName,
        displayName: read(base.DisplayName, logicalName),
        rawType,
        requiredLevel: REQUIRED[enumValue(base, "RequiredLevel")] ?? "none",
        isValidForCreate: bool(base, "IsValidForCreate"),
        isValidForUpdate: bool(base, "IsValidForUpdate"),
        isPrimaryId: bool(base, "IsPrimaryId"),
        isPrimaryName: bool(base, "IsPrimaryName"),
        isCustom: bool(base, "IsCustomAttribute"),
        attributeOf: strOrNull(base, "AttributeOf"),
        computed: COMPUTED[numOrNull(base, "SourceType") ?? 0] ?? null,
        deprecated: strOrNull(base, "DeprecatedVersion") !== null,
        onForms: bool(base, "IsValidForForm"),
    };
    const t = typed ?? {};
    const type = TYPE_BY_NAME[rawType] ?? "other";
    switch (type) {
        case "text":
            return { ...common, type, maxLength: numOrNull(t, "MaxLength"), format: strOrNull(t, "Format") };
        case "memo":
            return { ...common, type, maxLength: numOrNull(t, "MaxLength") };
        case "integer":
            return {
                ...common,
                type,
                min: numOrNull(t, "MinValue"),
                max: numOrNull(t, "MaxValue"),
                precision: numOrNull(t, "Precision"),
                format: strOrNull(t, "Format"),
            };
        case "bigint":
        case "decimal":
        case "double":
        case "money":
            return { ...common, type, min: numOrNull(t, "MinValue"), max: numOrNull(t, "MaxValue"), precision: numOrNull(t, "Precision") };
        case "boolean":
            return { ...common, type, trueOption: readBooleanOption(read, typed, "TrueOption"), falseOption: readBooleanOption(read, typed, "FalseOption") };
        case "datetime":
            return { ...common, type, dateOnly: str(t, "Format") === "DateOnly", behavior: enumValue(t, "DateTimeBehavior") || "UserLocal" };
        case "choice":
        case "choices":
            return { ...common, type, options: readOptions(read, typed) };
        case "state":
            return { ...common, type, options: readStateOptions(read, typed) };
        case "status":
            return { ...common, type, options: readStatusOptions(read, typed) };
        case "lookup":
        case "customer":
        case "owner":
            return { ...common, type, targets: Array.isArray(t.Targets) ? (t.Targets as string[]) : [] };
        case "image":
            return { ...common, type };
        default:
            return { ...common, type: type === "uniqueidentifier" ? "uniqueidentifier" : "other" };
    }
}

function buildLookups(columns: ColumnInfo[], manyToOne: Raw[]): LookupInfo[] {
    const lookups: LookupInfo[] = [];
    for (const column of columns) {
        if (column.type !== "lookup" && column.type !== "customer" && column.type !== "owner") continue;
        if (column.attributeOf) continue;
        const rels = manyToOne.filter((r) => str(r, "ReferencingAttribute") === column.logicalName);
        const targets = column.targets.flatMap((table) => {
            // Owner lookups target systemuser and team, but Dataverse models them as one relationship to the virtual "owner" table.
            const rel = rels.find((r) => str(r, "ReferencedEntity") === table) ?? rels.find((r) => str(r, "ReferencedEntity") === "owner");
            if (!rel) return [];
            return [
                {
                    table,
                    referencedColumn: str(rel, "ReferencedAttribute"),
                    navigationProperty: str(rel, "ReferencingEntityNavigationPropertyName"),
                    relationship: str(rel, "SchemaName"),
                },
            ];
        });
        lookups.push({ column: column.logicalName, displayName: column.displayName, type: column.type, requiredLevel: column.requiredLevel, targets });
    }
    return lookups.sort((a, b) => a.column.localeCompare(b.column));
}

async function get(client: DataverseClient, table: string, url: string): Promise<unknown> {
    try {
        return await client.getJson(url);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`Metadata for table '${table}' could not be loaded: ${reason}`, { cause: error });
    }
}

/**
 * Everything the designer needs to know about one table: columns with their generator
 * constraints, lookups with every target and navigation property, and the lookups on
 * other tables that point here. About 18 metadata requests, sent in parallel. Names are in
 * `languageCode` (see labelReader) when given.
 */
export async function loadTableDetail(client: DataverseClient, table: string, languageCode?: number): Promise<TableDetail> {
    const read = labelReader(languageCode);
    const root = tableUrl(table);
    const tableUrlWithSelect = `${root}?${TABLE_SELECT}`;
    const baseUrl = `${root}/Attributes?$select=${BASE_PROPERTIES.join(",")}`;
    const m2oUrl = `${root}/ManyToOneRelationships?$select=${REL_PROPERTIES.join(",")}`;
    const o2mUrl = `${root}/OneToManyRelationships?$select=${REL_PROPERTIES.join(",")}`;
    const m2mUrl = `${root}/ManyToManyRelationships?$select=${M2M_PROPERTIES.join(",")}`;
    const typedNames = Object.keys(TYPED_QUERIES) as TypedName[];

    const [tableRes, baseRes, m2oRes, o2mRes, m2mRes, ...typedRes] = await Promise.all([
        get(client, table, tableUrlWithSelect),
        get(client, table, baseUrl),
        get(client, table, m2oUrl),
        get(client, table, o2mUrl),
        get(client, table, m2mUrl),
        ...typedNames.map((name) => get(client, table, `${root}/Attributes/Microsoft.Dynamics.CRM.${name}?${TYPED_QUERIES[name]}`)),
    ]);

    const typedByColumn = new Map<string, Raw>();
    typedRes.forEach((res, i) => {
        for (const row of collection(res, typedNames[i] ?? "")) typedByColumn.set(str(row, "LogicalName"), row);
    });

    // Dataverse flags more than the key as primary id (contact: address1_addressid and its siblings), so the
    // table's own PrimaryIdAttribute decides which column leads the list.
    const summary = toTableSummary(entity(tableRes, tableUrlWithSelect), read);
    const columns = collection(baseRes, baseUrl)
        .map((raw) => toColumn(read, raw, typedByColumn.get(str(raw, "LogicalName"))))
        .sort(
            (a, b) =>
                Number(b.logicalName === summary.primaryIdColumn) - Number(a.logicalName === summary.primaryIdColumn) ||
                Number(b.isPrimaryName) - Number(a.isPrimaryName) ||
                a.logicalName.localeCompare(b.logicalName),
        );

    const referencedBy: ReferencingLookup[] = collection(o2mRes, o2mUrl)
        .map((r) => ({ table: str(r, "ReferencingEntity"), column: str(r, "ReferencingAttribute"), relationship: str(r, "SchemaName") }))
        .sort((a, b) => a.table.localeCompare(b.table) || a.column.localeCompare(b.column));

    // Seen from this table, the other end is the entity that is not this one (a relationship of a table with itself has this one on both ends).
    const manyToMany: ManyToManyInfo[] = collection(m2mRes, m2mUrl)
        .map((r) => ({
            relationship: str(r, "SchemaName"),
            otherTable: str(r, "Entity1LogicalName") === table ? str(r, "Entity2LogicalName") : str(r, "Entity1LogicalName"),
        }))
        .sort((a, b) => a.relationship.localeCompare(b.relationship));

    return { table: summary, columns, lookups: buildLookups(columns, collection(m2oRes, m2oUrl)), referencedBy, manyToMany };
}
