/**
 * The demo environment: a small but realistic Dataverse metadata set in raw Web API shape.
 * Used by the fake adapter in tests and by `npm run dev` (demo mode without D365).
 *
 * Deliberately includes the awkward cases the tool must handle generically:
 * several lookups to the same table, polymorphic customer and owner lookups, helper
 * columns, global choices, a table without display name, a display name that exists only
 * in another language, an intersect table and a
 * private table that must never show up.
 */
import { A, entityDefinition, manyToMany, relationship, type Raw, type RelSpec } from "./rawBuilders";

export interface RawEnvironment {
    /** Null mimics a host without an active connection. */
    environment: { name: string; url: string; stage?: string } | null;
    entityDefinitions: Raw[];
    attributes: Record<string, Raw[]>;
    relationships: Raw[];
    /** Rows of the solution table. Missing: the environment has none. */
    solutions?: Raw[] | undefined;
    /** Rows of the solutioncomponent table (componenttype 1 is a table). */
    solutionComponents?: Raw[] | undefined;
    /** Many-to-many relationships; each table lists the ones it takes part in. */
    manyToMany?: Raw[] | undefined;
    /** Plug-in steps; a column of the message filter is a flat key ("sdkmessagefilterid/primaryobjecttypecode"), the message a nested row. */
    pluginSteps?: Raw[] | undefined;
    /** Rows of the workflow table: classic workflows (category 0) and cloud flows (category 5, trigger table in clientdata). */
    workflows?: Raw[] | undefined;
    /** Rows that already exist in tables of the environment, by table logical name; the writer starts with them too. */
    records?: Record<string, Raw[]> | undefined;
}

/** A plug-in step of the demo environment. */
function step(name: string, table: string, message: string, options: { stage?: number; mode?: number; hidden?: boolean; enabled?: boolean } = {}): Raw {
    return {
        name,
        stage: options.stage ?? 40,
        mode: options.mode ?? 0,
        ishidden: { Value: options.hidden ?? false },
        statecode: options.enabled === false ? 1 : 0,
        "sdkmessagefilterid/primaryobjecttypecode": table,
        sdkmessageid: { name: message },
    };
}

const tables = [
    entityDefinition({ logicalName: "account", displayName: "Firma", entitySetName: "accounts", objectTypeCode: 1 }),
    entityDefinition({ logicalName: "contact", displayName: "Kontakt", entitySetName: "contacts", primaryName: "fullname", objectTypeCode: 2 }),
    entityDefinition({ logicalName: "opportunity", displayName: "Verkaufschance", entitySetName: "opportunities", objectTypeCode: 3 }),
    entityDefinition({ logicalName: "lead", displayName: "Lead", entitySetName: "leads", primaryName: "fullname", objectTypeCode: 4 }),
    entityDefinition({ logicalName: "systemuser", displayName: "Benutzer", entitySetName: "systemusers", primaryName: "fullname", objectTypeCode: 8 }),
    entityDefinition({ logicalName: "team", displayName: "Team", entitySetName: "teams", objectTypeCode: 9 }),
    entityDefinition({
        logicalName: "transactioncurrency",
        displayName: "Währung",
        entitySetName: "transactioncurrencies",
        primaryName: "currencyname",
        objectTypeCode: 9105,
    }),
    entityDefinition({ logicalName: "incident", displayName: "Fall", entitySetName: "incidents", primaryName: "title", objectTypeCode: 112 }),
    entityDefinition({ logicalName: "product", displayName: "Produkt", entitySetName: "products", objectTypeCode: 1024 }),
    entityDefinition({ logicalName: "pricelevel", displayName: "Price List", entitySetName: "pricelevels", labelInOtherLanguage: true, objectTypeCode: 1022 }),
    entityDefinition({ logicalName: "quote", displayName: "Angebot", entitySetName: "quotes", objectTypeCode: 1084 }),
    entityDefinition({ logicalName: "salesorder", displayName: "Auftrag", entitySetName: "salesorders", objectTypeCode: 1088 }),
    entityDefinition({
        logicalName: "task",
        displayName: "Aufgabe",
        entitySetName: "tasks",
        primaryId: "activityid",
        primaryName: "subject",
        activity: true,
        objectTypeCode: 4212,
    }),
    entityDefinition({
        logicalName: "annotation",
        displayName: "Notiz",
        entitySetName: "annotations",
        primaryName: "subject",
        objectTypeCode: 5,
    }),
    entityDefinition({
        logicalName: "new_anfrage",
        displayName: "Anfrage",
        entitySetName: "new_anfrages",
        primaryName: "new_name",
        custom: true,
        enforceStateTransitions: true,
        objectTypeCode: 10234,
    }),
    entityDefinition({
        logicalName: "new_kampagnenkanal",
        displayName: null,
        entitySetName: "new_kampagnenkanals",
        primaryName: "new_name",
        custom: true,
        objectTypeCode: 10235,
    }),
    entityDefinition({
        logicalName: "new_anfrage_product",
        displayName: "Anfrage-Produkt",
        entitySetName: "new_anfrage_productset",
        primaryName: null,
        custom: true,
        intersect: true,
        objectTypeCode: 10236,
    }),
    entityDefinition({
        logicalName: "msdyn_privateconfig",
        displayName: "Interne Konfiguration",
        entitySetName: "msdyn_privateconfigs",
        private: true,
        objectTypeCode: 10237,
    }),
];

const ownerColumns = (): Raw[] => [A.owner(), A.entityName("owneridtype", "ownerid"), A.helperName("owneridname", "ownerid")];

function minimal(idName: string, name: string | null, display: string): Raw[] {
    const cols = [A.id(idName, display)];
    if (name) cols.push(A.text(name, "Name", 160, { primaryName: true, required: "ApplicationRequired" }));
    return cols;
}

const attributes: Record<string, Raw[]> = {
    account: [
        A.id("accountid", "Firma"),
        A.text("name", "Firmenname", 160, { primaryName: true, required: "ApplicationRequired" }),
        A.text("emailaddress1", "E-Mail", 100, { format: "Email" }),
        A.text("telephone1", "Telefon", 50, { format: "Phone" }),
        A.text("websiteurl", "Website", 200, { format: "Url" }),
        A.integer("numberofemployees", "Mitarbeiter", 0, 1000000000),
        A.money("revenue", "Jahresumsatz"),
        A.integer("opendeals", "Offene Verkaufschancen", 0, 1000000000, { create: false, update: false, source: 2 }),
        A.lookup("transactioncurrencyid", "Währung", ["transactioncurrency"]),
        A.globalChoice("industrycode", "Branche", [
            [1, "Buchhaltung"],
            [2, "Landwirtschaft"],
            [3, "Bauwesen"],
        ]),
        A.lookup("primarycontactid", "Hauptkontakt", ["contact"]),
        A.helperName("primarycontactidname", "primarycontactid"),
        A.lookup("parentaccountid", "Übergeordnete Firma", ["account"]),
        A.helperName("parentaccountidname", "parentaccountid"),
        ...ownerColumns(),
        A.state([
            [0, "Aktiv", 1],
            [1, "Inaktiv", 2],
        ]),
        A.status([
            [1, "Aktiv", 0],
            [2, "Inaktiv", 1],
        ]),
        A.date("createdon", "Erstellt am", false, { create: false, update: false }),
    ],
    contact: [
        A.id("contactid", "Kontakt"),
        // Like the live service: the embedded address ids are flagged as primary id columns, too.
        A.id("address1_addressid", "Adresse 1: ID"),
        A.text("fullname", "Vollständiger Name", 160, { primaryName: true, create: false, update: false }),
        A.text("firstname", "Vorname", 50, { required: "Recommended" }),
        A.text("lastname", "Nachname", 50, { required: "ApplicationRequired" }),
        A.integer("address1_utcoffset", "Adresse 1: UTC-Offset", -1500, 1500, { format: "TimeZone" }),
        A.text("traversedpath", "(Veraltet) Durchlaufener Pfad", 1250, { deprecated: true, form: false }),
        A.integer("utcconversiontimezonecode", "UTC-Umrechnungs-Zeitzonencode", -1, 2147483647, { form: false }),
        A.text("emailaddress1", "E-Mail", 100, { format: "Email" }),
        A.text("telephone1", "Telefon geschäftlich", 50, { format: "Phone" }),
        A.date("birthdate", "Geburtstag", true),
        A.memo("description", "Beschreibung", 2000),
        A.boolean("donotemail", "Keine E-Mails", "Nicht zulassen", "Zulassen"),
        A.choice("gendercode", "Geschlecht", [
            [1, "Männlich"],
            [2, "Weiblich"],
        ]),
        A.image("entityimage", "Bild"),
        A.customer("parentcustomerid", "Firmenname"),
        A.entityName("parentcustomeridtype", "parentcustomerid"),
        A.helperName("parentcustomeridname", "parentcustomerid"),
        ...ownerColumns(),
        A.state([
            [0, "Aktiv", 1],
            [1, "Inaktiv", 2],
        ]),
        A.status([
            [1, "Aktiv", 0],
            [2, "Inaktiv", 1],
        ]),
    ],
    new_anfrage: [
        A.id("new_anfrageid", "Anfrage"),
        A.text("new_name", "Name", 200, { primaryName: true, required: "ApplicationRequired" }),
        A.lookup("new_kundeid", "Kunde", ["contact"], { required: "ApplicationRequired" }),
        A.helperName("new_kundeidname", "new_kundeid"),
        A.lookup("new_ansprechpartnerid", "Ansprechpartner", ["contact"]),
        A.helperName("new_ansprechpartneridname", "new_ansprechpartnerid"),
        A.lookup("new_vermittlerid", "Vermittler", ["contact"]),
        A.helperName("new_vermittleridname", "new_vermittlerid"),
        // Set by the system, never by the caller: a lookup a record cannot be created with.
        A.lookup("createdby", "Erstellt von", ["systemuser"], { create: false, update: false }),
        A.helperName("createdbyname", "createdby"),
        // The date a record counts as created, settable once when it is created (for data that should look older).
        A.date("overriddencreatedon", "Datensatz erstellt am", true, { update: false }),
        A.lookup("new_kampagnenkanalid", "Kampagnenkanal", ["new_kampagnenkanal"]),
        A.choice(
            "new_kanal",
            "Kanal",
            [
                [100000000, "Webformular"],
                [100000001, "Telefon"],
                [100000002, "E-Mail"],
                [100000003, "Messe"],
            ],
            { required: "ApplicationRequired" },
        ),
        A.choices("new_interessen", "Interessen", [
            [100000000, "Beratung"],
            [100000001, "Wartung"],
            [100000002, "Schulung"],
        ]),
        A.date("new_eingang", "Eingang", true),
        A.decimal("new_wahrscheinlichkeit", "Wahrscheinlichkeit", 0, 100, 2),
        A.double("new_entfernung", "Entfernung (km)", 0, 20000, 1),
        A.money("new_volumen", "Volumen"),
        A.memo("new_beschreibung", "Beschreibung", 2000),
        // Worked out by Dataverse, never written: a rollup (number of positions) and a calculated column (title from name and channel).
        A.integer("new_positionen", "Positionen", 0, 1000, { create: false, update: false, source: 2 }),
        A.text("new_titel", "Titel", 300, { create: false, update: false, source: 1 }),
        ...ownerColumns(),
        A.state([
            [0, "Aktiv", 1],
            [1, "Inaktiv", 2],
        ]),
        // Enforced transitions: Abgeschlossen only after In Bearbeitung, Abgelehnt from both open reasons.
        A.status([
            [1, "Offen", 0, [100000000, 100000001]],
            [100000000, "In Bearbeitung", 0, [2, 100000001]],
            [2, "Abgeschlossen", 1, []],
            [100000001, "Abgelehnt", 1, []],
        ]),
    ],
    salesorder: [
        A.id("salesorderid", "Auftrag"),
        A.text("name", "Name", 300, { primaryName: true, required: "ApplicationRequired" }),
        A.customer("customerid", "Potenzieller Kunde", { required: "SystemRequired" }),
        A.entityName("customeridtype", "customerid"),
        A.helperName("customeridname", "customerid"),
        A.lookup("pricelevelid", "Preisliste", ["pricelevel"], { required: "ApplicationRequired" }),
        A.helperName("pricelevelidname", "pricelevelid"),
        A.lookup("new_anfrageid", "Anfrage", ["new_anfrage"]),
        A.boolean("ispricelocked", "Preise gesperrt", "Ja", "Nein", { required: "SystemRequired" }),
        A.money("totalamount", "Gesamtbetrag", { create: false, update: false }),
        A.date("requestdeliveryby", "Gewünschte Lieferung", true),
        ...ownerColumns(),
        A.state([
            [0, "Aktiv", 1],
            [1, "Übermittelt", 3],
            [2, "Storniert", 4],
            [3, "Erfüllt", 100001],
            [4, "In Rechnung gestellt", 100003],
        ]),
        A.status([
            [1, "Neu", 0],
            [2, "Ausstehend", 0],
            [3, "In Bearbeitung", 1],
            [4, "Kein Geld", 2],
            [100001, "Vollständig", 3],
            [100002, "Teilweise", 3],
            [100003, "In Rechnung gestellt", 4],
        ]),
    ],
    pricelevel: [
        A.id("pricelevelid", "Preisliste"),
        A.text("name", "Name", 100, { primaryName: true, required: "SystemRequired" }),
        A.date("begindate", "Beginn", true),
        A.date("enddate", "Ende", true),
        A.state([
            [0, "Aktiv", 100001],
            [1, "Inaktiv", 100002],
        ]),
        A.status([
            [100001, "Aktiv", 0],
            [100002, "Inaktiv", 1],
        ]),
    ],
    systemuser: [...minimal("systemuserid", null, "Benutzer"), A.text("fullname", "Vollständiger Name", 200, { primaryName: true, create: false })],
    team: minimal("teamid", "name", "Team"),
    transactioncurrency: [
        A.id("transactioncurrencyid", "Währung"),
        A.text("currencyname", "Währungsname", 100, { primaryName: true, required: "ApplicationRequired" }),
        A.text("isocurrencycode", "ISO-Code", 5, { required: "ApplicationRequired" }),
    ],
    opportunity: [
        ...minimal("opportunityid", "name", "Verkaufschance"),
        A.customer("customerid", "Potenzieller Kunde"),
        A.date("estimatedclosedate", "Voraussichtlicher Abschluss", true, {}, "UserLocal"),
        ...ownerColumns(),
        A.state([
            [0, "Offen", 1],
            [1, "Gewonnen", 3],
            [2, "Verloren", 4],
        ]),
        A.status([
            [1, "In Bearbeitung", 0],
            [2, "Zurückgestellt", 0],
            [3, "Gewonnen", 1],
            [4, "Abgebrochen", 2],
            [5, "Ausgestochen", 2],
        ]),
    ],
    lead: [
        ...minimal("leadid", null, "Lead"),
        A.text("fullname", "Name", 160, { primaryName: true, create: false }),
        A.text("lastname", "Nachname", 50, { required: "ApplicationRequired" }),
        A.state([
            [0, "Offen", 1],
            [1, "Qualifiziert", 3],
            [2, "Disqualifiziert", 4],
        ]),
        A.status([
            [1, "Neu", 0],
            [2, "Kontaktiert", 0],
            [3, "Qualifiziert", 1],
            [4, "Verloren", 2],
            [5, "Nicht erreichbar", 2],
        ]),
    ],
    incident: [
        ...minimal("incidentid", null, "Fall"),
        A.text("title", "Titel", 200, { primaryName: true, required: "ApplicationRequired" }),
        A.customer("customerid", "Kunde", { required: "SystemRequired" }),
        A.state([
            [0, "Aktiv", 1],
            [1, "Gelöst", 5],
            [2, "Storniert", 6],
        ]),
        A.status([
            [1, "In Bearbeitung", 0],
            [2, "Zurückgestellt", 0],
            [5, "Problem gelöst", 1],
            [1000, "Information bereitgestellt", 1],
            [6, "Storniert", 2],
        ]),
    ],
    product: minimal("productid", "name", "Produkt"),
    quote: [
        ...minimal("quoteid", "name", "Angebot"),
        A.customer("customerid", "Potenzieller Kunde"),
        A.lookup("pricelevelid", "Preisliste", ["pricelevel"]),
        A.state([
            [0, "Entwurf", 1],
            [1, "Aktiv", 2],
            [2, "Gewonnen", 4],
            [3, "Geschlossen", 5],
        ]),
        A.status([
            [1, "In Bearbeitung", 0],
            [2, "In Bearbeitung", 1],
            [3, "Offen", 1],
            [4, "Gewonnen", 2],
            [5, "Verloren", 3],
            [6, "Storniert", 3],
            [7, "Überarbeitet", 3],
        ]),
    ],
    task: [
        A.id("activityid", "Aufgabe"),
        A.text("subject", "Betreff", 200, { primaryName: true, required: "ApplicationRequired" }),
        A.date("scheduledend", "Fälligkeitsdatum", false),
        A.memo("description", "Beschreibung", 2000),
        A.lookup("regardingobjectid", "Betrifft", ["account", "contact"]),
        A.entityName("regardingobjecttypecode", "regardingobjectid"),
        A.helperName("regardingobjectidname", "regardingobjectid"),
    ],
    annotation: [
        A.id("annotationid", "Notiz"),
        A.text("subject", "Titel", 500, { primaryName: true }),
        A.memo("notetext", "Beschreibung", 100000),
        A.text("filename", "Dateiname", 255),
        A.text("mimetype", "MIME-Typ", 256),
        A.text("documentbody", "Dokument", 1073741823),
        A.boolean("isdocument", "Ist Dokument", "Ja", "Nein", { create: false }),
        A.lookup("objectid", "Betrifft", ["account", "contact"]),
        A.entityName("objecttypecode", "objectid"),
        A.helperName("objectidname", "objectid"),
    ],
    new_kampagnenkanal: minimal("new_kampagnenkanalid", "new_name", "Kampagnenkanal"),
    new_anfrage_product: [A.id("new_anfrage_productid", "Anfrage-Produkt"), A.guid("new_anfrageid", "Anfrage"), A.guid("productid", "Produkt")],
    msdyn_privateconfig: minimal("msdyn_privateconfigid", "name", "Interne Konfiguration"),
};

const rel = (r: RelSpec) => relationship(r);
/** `suffix` is what follows the target in the navigation property: a task is `regardingobjectid_contact_task`, a note `objectid_contact`. */
const customerRels = (table: string, set: string, column: string, suffix = ""): Raw[] =>
    ["account", "contact"].map((target) =>
        rel({
            schemaName: `${table}_${column}_${target}`,
            referencingEntity: table,
            referencingAttribute: column,
            referencedEntity: target,
            referencedAttribute: `${target}id`,
            referencingNav: `${column}_${target}${suffix}`,
            referencedNav: `${set}_${column}_${target}`,
        }),
    );
const ownerRel = (table: string, set: string): Raw =>
    rel({
        schemaName: `owner_${set}`,
        referencingEntity: table,
        referencingAttribute: "ownerid",
        referencedEntity: "owner",
        referencedAttribute: "ownerid",
        referencingNav: "ownerid",
        referencedNav: `owner_${set}`,
    });

const relationships: Raw[] = [
    rel({
        schemaName: "account_primary_contact",
        referencingEntity: "account",
        referencingAttribute: "primarycontactid",
        referencedEntity: "contact",
        referencedAttribute: "contactid",
        referencingNav: "primarycontactid",
        referencedNav: "account_primary_contact",
    }),
    rel({
        schemaName: "account_parent_account",
        referencingEntity: "account",
        referencingAttribute: "parentaccountid",
        referencedEntity: "account",
        referencedAttribute: "accountid",
        referencingNav: "parentaccountid",
        referencedNav: "account_parent_account",
    }),
    ownerRel("account", "accounts"),
    rel({
        schemaName: "transactioncurrency_account",
        referencingEntity: "account",
        referencingAttribute: "transactioncurrencyid",
        referencedEntity: "transactioncurrency",
        referencedAttribute: "transactioncurrencyid",
        referencingNav: "transactioncurrencyid",
        referencedNav: "transactioncurrency_account",
    }),
    ...customerRels("contact", "contacts", "parentcustomerid"),
    ownerRel("contact", "contacts"),
    ...customerRels("annotation", "annotations", "objectid"),
    ...customerRels("task", "tasks", "regardingobjectid", "_task"),
    // Custom lookups: the navigation property follows the lookup's SchemaName, not its logical name.
    rel({
        schemaName: "lk_new_anfrage_createdby",
        referencingEntity: "new_anfrage",
        referencingAttribute: "createdby",
        referencedEntity: "systemuser",
        referencedAttribute: "systemuserid",
        referencingNav: "createdby",
        referencedNav: "lk_new_anfrage_createdby",
    }),
    rel({
        schemaName: "new_contact_new_anfrage_kundeid",
        referencingEntity: "new_anfrage",
        referencingAttribute: "new_kundeid",
        referencedEntity: "contact",
        referencedAttribute: "contactid",
        referencingNav: "new_KundeId",
        referencedNav: "new_contact_new_anfrage_kundeid",
    }),
    rel({
        schemaName: "new_contact_new_anfrage_ansprechpartnerid",
        referencingEntity: "new_anfrage",
        referencingAttribute: "new_ansprechpartnerid",
        referencedEntity: "contact",
        referencedAttribute: "contactid",
        referencingNav: "new_AnsprechpartnerId",
        referencedNav: "new_contact_new_anfrage_ansprechpartnerid",
    }),
    rel({
        schemaName: "new_contact_new_anfrage_vermittlerid",
        referencingEntity: "new_anfrage",
        referencingAttribute: "new_vermittlerid",
        referencedEntity: "contact",
        referencedAttribute: "contactid",
        referencingNav: "new_VermittlerId",
        referencedNav: "new_contact_new_anfrage_vermittlerid",
    }),
    rel({
        schemaName: "new_new_kampagnenkanal_new_anfrage",
        referencingEntity: "new_anfrage",
        referencingAttribute: "new_kampagnenkanalid",
        referencedEntity: "new_kampagnenkanal",
        referencedAttribute: "new_kampagnenkanalid",
        referencingNav: "new_KampagnenkanalId",
        referencedNav: "new_new_kampagnenkanal_new_anfrage",
    }),
    ownerRel("new_anfrage", "new_anfrages"),
    ...customerRels("salesorder", "salesorders", "customerid"),
    rel({
        schemaName: "price_level_orders",
        referencingEntity: "salesorder",
        referencingAttribute: "pricelevelid",
        referencedEntity: "pricelevel",
        referencedAttribute: "pricelevelid",
        referencingNav: "pricelevelid",
        referencedNav: "price_level_orders",
    }),
    rel({
        schemaName: "new_new_anfrage_salesorder",
        referencingEntity: "salesorder",
        referencingAttribute: "new_anfrageid",
        referencedEntity: "new_anfrage",
        referencedAttribute: "new_anfrageid",
        referencingNav: "new_AnfrageId",
        referencedNav: "new_new_anfrage_salesorder",
    }),
    ownerRel("salesorder", "salesorders"),
    ...customerRels("opportunity", "opportunities", "customerid"),
    ownerRel("opportunity", "opportunities"),
    ...customerRels("incident", "incidents", "customerid"),
    ...customerRels("quote", "quotes", "customerid"),
    rel({
        schemaName: "price_level_quotes",
        referencingEntity: "quote",
        referencingAttribute: "pricelevelid",
        referencedEntity: "pricelevel",
        referencedAttribute: "pricelevelid",
        referencingNav: "pricelevelid",
        referencedNav: "price_level_quotes",
    }),
];

const tableId = (logicalName: string): string => {
    const found = tables.find((t) => t.LogicalName === logicalName)?.MetadataId;
    if (typeof found !== "string") throw new Error(`demo table ${logicalName} missing`);
    return found;
};

function solution(n: number, uniqueName: string, friendlyName: string, opts: { managed?: boolean; visible?: boolean } = {}): Raw {
    return {
        solutionid: `5eed0000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`,
        uniquename: uniqueName,
        friendlyname: friendlyName,
        ismanaged: opts.managed ?? false,
        isvisible: opts.visible ?? true,
    };
}

/** Solutions: a customer solution with an intersect table, a smaller one, an empty one, a managed Microsoft one, and the two every environment has. */
const solutions: Raw[] = [
    solution(1, "Default", "Default Solution"),
    solution(2, "Active", "Active Solution", { visible: false }),
    solution(3, "new_anfragen", "Anfragen-Verwaltung"),
    solution(4, "new_kampagnen", "Kampagnen"),
    solution(5, "new_leer", "Leere Lösung"),
    solution(6, "msdynce_sales", "Dynamics 365 Sales", { managed: true }),
];

const solutionId = (uniqueName: string): string => String(solutions.find((s) => s.uniquename === uniqueName)?.solutionid);

let componentCounter = 0;
function component(uniqueName: string, objectId: string, componentType = 1): Raw {
    componentCounter += 1;
    return {
        solutioncomponentid: `c0de0000-0000-4000-8000-${componentCounter.toString(16).padStart(12, "0")}`,
        objectid: objectId,
        componenttype: componentType,
        _solutionid_value: solutionId(uniqueName),
    };
}

const solutionComponents: Raw[] = [
    ...["account", "new_anfrage", "new_kampagnenkanal", "new_anfrage_product"].map((t) => component("new_anfragen", tableId(t))),
    // A column of "contact" (component type 2) is in the solution, but not the table: it must not list "contact".
    component("new_anfragen", "a77f0000-0000-4000-8000-000000000001", 2),
    component("new_kampagnen", tableId("new_kampagnenkanal")),
    ...["account", "contact", "lead", "opportunity", "quote", "salesorder", "product"].map((t) => component("msdynce_sales", tableId(t))),
];

export const demoEnvironment: RawEnvironment = {
    environment: { name: "Contoso DEV (Demo)", url: "https://contoso-dev.crm4.dynamics.com", stage: "Dev" },
    entityDefinitions: tables,
    attributes,
    relationships,
    solutions,
    solutionComponents,
    manyToMany: [
        manyToMany({ schemaName: "new_anfrage_product", entity1: "new_anfrage", entity2: "product" }),
        manyToMany({ schemaName: "teammembership_association", entity1: "team", entity2: "systemuser" }),
    ],
    pluginSteps: [
        step("Anfrage: Nummer vergeben", "new_anfrage", "Create", { stage: 20 }),
        step("Anfrage: Nummer vergeben", "new_anfrage", "Update", { stage: 20 }),
        step("Kontakt: Dubletten prüfen", "contact", "Create", { stage: 10, mode: 0 }),
        step("Kontakt löschen", "contact", "Delete", { stage: 20 }),
        step("Platform: Account audit", "account", "Create", { hidden: true }),
        step("Kontakt: alter Schritt", "contact", "Create", { enabled: false }),
    ],
    workflows: [
        { name: "Anfrage bestätigen", category: 0, statecode: 1, primaryentity: "new_anfrage", clientdata: null },
        { name: "Entwurf eines Workflows", category: 0, statecode: 0, primaryentity: "new_anfrage", clientdata: null },
        {
            name: "Neuer Kontakt: Teams-Nachricht",
            category: 5,
            statecode: 1,
            primaryentity: "none",
            clientdata:
                '{"properties":{"definition":{"triggers":{"When_a_row_is_added":{"inputs":{"parameters":{"subscriptionRequest/entityname":"contact"}}}}}}}',
        },
    ],
    records: {
        contact: [
            {
                contactid: "00000000-0000-4000-8000-0000000000f1",
                fullname: "Erika Beispiel",
                firstname: "Erika",
                lastname: "Beispiel",
                emailaddress1: "erika@example.invalid",
                _parentcustomerid_value: "00000000-0000-4000-8000-0000000000f3",
                statecode: 0,
                statuscode: 1,
            },
        ],
        account: [{ accountid: "00000000-0000-4000-8000-0000000000f3", name: "Beispiel GmbH", statecode: 0, statuscode: 1 }],
        new_anfrage: [
            {
                new_anfrageid: "00000000-0000-4000-8000-0000000000f2",
                new_name: "Anfrage Beispiel",
                new_kanal: 100000003,
                _new_kundeid_value: "00000000-0000-4000-8000-0000000000f1",
                _new_vermittlerid_value: null,
                statecode: 0,
                statuscode: 1,
            },
        ],
        product: [{ productid: "00000000-0000-4000-8000-0000000000e1", name: "Standardprodukt" }],
        systemuser: [{ systemuserid: "00000000-0000-4000-8000-0000000000b1", fullname: "Anna Admin" }],
        team: [{ teamid: "00000000-0000-4000-8000-0000000000c1", name: "Vertrieb" }],
        transactioncurrency: [{ transactioncurrencyid: "00000000-0000-4000-8000-0000000000d1", currencyname: "Euro", isocurrencycode: "EUR" }],
        pricelevel: [
            { pricelevelid: "00000000-0000-4000-8000-0000000000a1", name: "Standardpreisliste" },
            { pricelevelid: "00000000-0000-4000-8000-0000000000a2", name: "O'Brien's Preise" },
        ],
    },
};
