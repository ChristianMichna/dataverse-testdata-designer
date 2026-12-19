/**
 * Helpers that build metadata in the exact JSON shape the Dataverse Web API returns
 * (odata.metadata=minimal). Fixtures use them so they stay short but realistic.
 * Everything here must match the live API; the live contract suite checks that.
 */
export type Raw = Record<string, unknown>;

let idCounter = 0;
function metadataId(): string {
    idCounter += 1;
    return `00000000-0000-4000-8000-${idCounter.toString(16).padStart(12, "0")}`;
}

/** English labels of some German ones. The Dataverse user of the demo speaks German; the others exist as a second language. */
const ENGLISH: Record<string, string> = {
    Firma: "Account",
    Kontakt: "Contact",
    Verkaufschance: "Opportunity",
    Benutzer: "User",
    Fall: "Case",
    Produkt: "Product",
    Angebot: "Quote",
    Auftrag: "Order",
    Aufgabe: "Task",
    Vorname: "First Name",
    Nachname: "Last Name",
    Firmenname: "Account Name",
};

/** A Dataverse Label. `onlyOtherLanguage` mimics a label that has no translation in the user's language. */
function label(text: string | null, onlyOtherLanguage = false): Raw {
    if (text === null) return { LocalizedLabels: [], UserLocalizedLabel: null };
    const l = { Label: text, LanguageCode: onlyOtherLanguage ? 1033 : 1031, IsManaged: true };
    const english = !onlyOtherLanguage && ENGLISH[text] ? [{ Label: ENGLISH[text], LanguageCode: 1033, IsManaged: true }] : [];
    return { LocalizedLabels: [l, ...english], UserLocalizedLabel: onlyOtherLanguage ? null : l };
}

export interface TableSpec {
    logicalName: string;
    displayName: string | null;
    entitySetName: string;
    primaryId?: string;
    primaryName?: string | null;
    custom?: boolean;
    activity?: boolean;
    intersect?: boolean;
    private?: boolean;
    enforceStateTransitions?: boolean;
    /** The display name exists only in another language than the user's. */
    labelInOtherLanguage?: boolean;
    objectTypeCode: number;
}

export function entityDefinition(t: TableSpec): Raw {
    const schema = t.logicalName.startsWith("new_")
        ? "new_" + t.logicalName.slice(4, 5).toUpperCase() + t.logicalName.slice(5)
        : t.logicalName.slice(0, 1).toUpperCase() + t.logicalName.slice(1);
    return {
        "@odata.type": "#Microsoft.Dynamics.CRM.EntityMetadata",
        MetadataId: metadataId(),
        LogicalName: t.logicalName,
        SchemaName: schema,
        DisplayName: label(t.displayName, t.labelInOtherLanguage),
        EntitySetName: t.entitySetName,
        PrimaryIdAttribute: t.primaryId ?? `${t.logicalName}id`,
        PrimaryNameAttribute: t.primaryName === undefined ? "name" : t.primaryName,
        IsCustomEntity: t.custom ?? false,
        IsActivity: t.activity ?? false,
        IsIntersect: t.intersect ?? false,
        IsPrivate: t.private ?? false,
        EnforceStateTransitions: t.enforceStateTransitions ?? false,
        ObjectTypeCode: t.objectTypeCode,
    };
}

type Level = "None" | "Recommended" | "ApplicationRequired" | "SystemRequired";

interface AttrOpts {
    required?: Level;
    create?: boolean;
    update?: boolean;
    primaryId?: boolean;
    primaryName?: boolean;
    custom?: boolean;
    attributeOf?: string | null;
    schemaName?: string;
    /** SourceType: 1 a calculated column, 2 a rollup column; left out for an ordinary one. */
    source?: 1 | 2;
    /** DeprecatedVersion: the column is marked as replaced; left out (null) for an ordinary one. */
    deprecated?: boolean;
    /** IsValidForForm: false for plumbing columns that never appear on a form. */
    form?: boolean;
}

function schemaOf(logical: string, custom: boolean): string {
    if (!custom) return logical;
    const rest = logical.slice(4);
    return "new_" + rest.slice(0, 1).toUpperCase() + rest.slice(1).replace(/id$/, "Id");
}

function base(odataType: string, attributeType: string, typeName: string, logical: string, display: string | null, o: AttrOpts): Raw {
    const custom = o.custom ?? logical.startsWith("new_");
    return {
        "@odata.type": `#Microsoft.Dynamics.CRM.${odataType}`,
        MetadataId: metadataId(),
        LogicalName: logical,
        SchemaName: o.schemaName ?? schemaOf(logical, custom),
        DisplayName: label(display),
        AttributeType: attributeType,
        AttributeTypeName: { Value: typeName },
        RequiredLevel: { Value: o.required ?? "None", CanBeChanged: true, ManagedPropertyLogicalName: "canmodifyrequirementlevelsettings" },
        IsValidForCreate: o.create ?? true,
        IsValidForUpdate: o.update ?? true,
        IsPrimaryId: o.primaryId ?? false,
        IsPrimaryName: o.primaryName ?? false,
        IsCustomAttribute: custom,
        AttributeOf: o.attributeOf ?? null,
        SourceType: o.source ?? 0,
        DeprecatedVersion: o.deprecated ? "9.0.0.0" : null,
        IsValidForForm: o.form ?? true,
        IsLogical: false,
    };
}

function options(list: Array<[number, string]>, extra?: (v: number) => Raw): Raw[] {
    return list.map(([value, text]) => ({ Value: value, Label: label(text), ...(extra ? extra(value) : {}) }));
}

export const A = {
    id(logical: string, display: string): Raw {
        return base("UniqueIdentifierAttributeMetadata", "Uniqueidentifier", "UniqueidentifierType", logical, display, {
            primaryId: true,
            update: false,
            required: "SystemRequired",
        });
    },
    /** Plain GUID column, e.g. the two keys of an N:N intersect table. */
    guid(logical: string, display: string): Raw {
        return base("UniqueIdentifierAttributeMetadata", "Uniqueidentifier", "UniqueidentifierType", logical, display, { create: false, update: false });
    },
    text(logical: string, display: string, maxLength: number, o: AttrOpts & { format?: "Text" | "Email" | "Phone" | "Url" } = {}): Raw {
        const format = o.format ?? "Text";
        return {
            ...base("StringAttributeMetadata", "String", "StringType", logical, display, o),
            MaxLength: maxLength,
            Format: format,
            FormatName: { Value: format },
        };
    },
    /** Read-only helper column such as "parentcustomeridname". */
    helperName(logical: string, of: string): Raw {
        return {
            ...base("StringAttributeMetadata", "String", "StringType", logical, null, { attributeOf: of, create: false, update: false }),
            MaxLength: 100,
            Format: "Text",
            FormatName: { Value: "Text" },
        };
    },
    image(logical: string, display: string, o: AttrOpts = {}): Raw {
        return base("ImageAttributeMetadata", "Virtual", "ImageType", logical, display, o);
    },
    memo(logical: string, display: string, maxLength: number, o: AttrOpts = {}): Raw {
        return { ...base("MemoAttributeMetadata", "Memo", "MemoType", logical, display, o), MaxLength: maxLength, Format: "TextArea" };
    },
    integer(
        logical: string,
        display: string,
        min: number,
        max: number,
        o: AttrOpts & { format?: "None" | "TimeZone" | "Language" | "Locale" | "Duration" } = {},
    ): Raw {
        return { ...base("IntegerAttributeMetadata", "Integer", "IntegerType", logical, display, o), MinValue: min, MaxValue: max, Format: o.format ?? "None" };
    },
    decimal(logical: string, display: string, min: number, max: number, precision: number, o: AttrOpts = {}): Raw {
        return { ...base("DecimalAttributeMetadata", "Decimal", "DecimalType", logical, display, o), MinValue: min, MaxValue: max, Precision: precision };
    },
    double(logical: string, display: string, min: number, max: number, precision: number, o: AttrOpts = {}): Raw {
        return { ...base("DoubleAttributeMetadata", "Double", "DoubleType", logical, display, o), MinValue: min, MaxValue: max, Precision: precision };
    },
    money(logical: string, display: string, o: AttrOpts = {}): Raw {
        return {
            ...base("MoneyAttributeMetadata", "Money", "MoneyType", logical, display, o),
            MinValue: -922337203685477,
            MaxValue: 922337203685477,
            Precision: 2,
            PrecisionSource: 2,
        };
    },
    boolean(logical: string, display: string, yes: string, no: string, o: AttrOpts = {}): Raw {
        return {
            ...base("BooleanAttributeMetadata", "Boolean", "BooleanType", logical, display, o),
            OptionSet: { TrueOption: { Value: 1, Label: label(yes) }, FalseOption: { Value: 0, Label: label(no) } },
        };
    },
    /** behavior defaults to DateOnly for dates and UserLocal for date-times; a date can also be UserLocal (e.g. estimatedclosedate). */
    date(logical: string, display: string, dateOnly: boolean, o: AttrOpts = {}, behavior = dateOnly ? "DateOnly" : "UserLocal"): Raw {
        return {
            ...base("DateTimeAttributeMetadata", "DateTime", "DateTimeType", logical, display, o),
            Format: dateOnly ? "DateOnly" : "DateAndTime",
            DateTimeBehavior: { Value: behavior },
        };
    },
    choice(logical: string, display: string, list: Array<[number, string]>, o: AttrOpts = {}): Raw {
        return {
            ...base("PicklistAttributeMetadata", "Picklist", "PicklistType", logical, display, o),
            OptionSet: { Options: options(list) },
            GlobalOptionSet: null,
        };
    },
    /** Choice that uses a global option set: options live under GlobalOptionSet. */
    globalChoice(logical: string, display: string, list: Array<[number, string]>, o: AttrOpts = {}): Raw {
        return {
            ...base("PicklistAttributeMetadata", "Picklist", "PicklistType", logical, display, o),
            OptionSet: null,
            GlobalOptionSet: { Options: options(list) },
        };
    },
    choices(logical: string, display: string, list: Array<[number, string]>, o: AttrOpts = {}): Raw {
        return {
            ...base("MultiSelectPicklistAttributeMetadata", "Virtual", "MultiSelectPicklistType", logical, display, o),
            OptionSet: { Options: options(list) },
            GlobalOptionSet: null,
        };
    },
    state(list: Array<[number, string, number]>): Raw {
        return {
            ...base("StateAttributeMetadata", "State", "StateType", "statecode", "Status", { required: "SystemRequired", create: false }),
            OptionSet: { Options: list.map(([v, t, defaultStatus]) => ({ Value: v, Label: label(t), DefaultStatus: defaultStatus })) },
        };
    },
    /** Reasons as [value, label, state, allowed next reasons]; without the last entry the environment lists no transitions. */
    status(list: Array<[number, string, number, number[]?]>): Raw {
        const transitionData = (from: number, to: number[] | undefined) =>
            to
                ? `<allowedtransitions xmlns="http://schemas.microsoft.com/crm/2009/WebServices">${to.map((t) => `<allowedtransition sourcestatusid="${String(from)}" tostatusid="${String(t)}" />`).join("")}</allowedtransitions>`
                : null;
        return {
            ...base("StatusAttributeMetadata", "Status", "StatusType", "statuscode", "Statusgrund", {}),
            OptionSet: { Options: list.map(([v, t, state, to]) => ({ Value: v, Label: label(t), State: state, TransitionData: transitionData(v, to) })) },
        };
    },
    lookup(logical: string, display: string, targets: string[], o: AttrOpts = {}): Raw {
        return { ...base("LookupAttributeMetadata", "Lookup", "LookupType", logical, display, o), Targets: targets };
    },
    customer(logical: string, display: string, o: AttrOpts = {}): Raw {
        return { ...base("LookupAttributeMetadata", "Customer", "CustomerType", logical, display, o), Targets: ["account", "contact"] };
    },
    owner(): Raw {
        return {
            ...base("LookupAttributeMetadata", "Owner", "OwnerType", "ownerid", "Besitzer", { required: "SystemRequired" }),
            Targets: ["systemuser", "team"],
        };
    },
    entityName(logical: string, of: string): Raw {
        return { ...base("EntityNameAttributeMetadata", "EntityName", "EntityNameType", logical, null, { attributeOf: of }) };
    },
};

export interface RelSpec {
    schemaName: string;
    referencingEntity: string;
    referencingAttribute: string;
    referencedEntity: string;
    referencedAttribute: string;
    referencingNav: string;
    referencedNav: string;
}

export function relationship(r: RelSpec): Raw {
    return {
        "@odata.type": "#Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata",
        MetadataId: metadataId(),
        SchemaName: r.schemaName,
        RelationshipType: "OneToManyRelationship",
        ReferencingEntity: r.referencingEntity,
        ReferencingAttribute: r.referencingAttribute,
        ReferencedEntity: r.referencedEntity,
        ReferencedAttribute: r.referencedAttribute,
        ReferencingEntityNavigationPropertyName: r.referencingNav,
        ReferencedEntityNavigationPropertyName: r.referencedNav,
    };
}

export interface ManyToManySpec {
    schemaName: string;
    entity1: string;
    entity2: string;
}

/** A many-to-many relationship, as ManyToManyRelationships returns it. */
export function manyToMany(r: ManyToManySpec): Raw {
    return {
        "@odata.type": "#Microsoft.Dynamics.CRM.ManyToManyRelationshipMetadata",
        MetadataId: metadataId(),
        SchemaName: r.schemaName,
        RelationshipType: "ManyToManyRelationship",
        Entity1LogicalName: r.entity1,
        Entity2LogicalName: r.entity2,
    };
}
