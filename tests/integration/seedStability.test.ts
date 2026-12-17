/**
 * Plans that use only fixed values, patterns and generated columns get the same values for the same seed as
 * before more ways to fill a column existed (the pinned values were produced by the version without them), so
 * a collection saved earlier previews and runs as it always did.
 */
import { beforeAll, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, connect, emptyScenario, setCount, setField, type CommandResult, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

const column = (table: string, name: string) => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

const ok = (result: CommandResult): Scenario => {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
};

it("keeps the values of a plan without the newer settings for the same seed", () => {
    let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 2);
    s = ok(setField(s, "n1", column("contact", "firstname"), { kind: "generated" }));
    s = ok(setField(s, "n1", column("contact", "lastname"), { kind: "pattern", pattern: "Meier {n}" }));
    s = ok(setField(s, "n1", column("contact", "emailaddress1"), { kind: "generated" }));
    s = setCount(addNode(s, "new_anfrage", { x: 300, y: 0 }).scenario, "n2", 2);
    s = ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    for (const name of ["new_wahrscheinlichkeit", "new_volumen", "new_eingang", "new_beschreibung"]) {
        s = ok(setField(s, "n2", column("new_anfrage", name), { kind: "generated" }));
    }
    s = ok(setField(s, "n2", column("new_anfrage", "new_kanal"), { kind: "fixed", value: 100000003 }));
    expect(previewRun(s, tables, { seed: 42, now: new Date("2026-12-16T09:00:00Z") }).records).toEqual(PINNED);
});

const PINNED = [
    {
        nodeId: "n1",
        number: 1,
        values: {
            emailaddress1: "vin.dolch@example.invalid",
            firstname: "Kilian",
            lastname: "TDG-DXY32-Meier 1",
        },
        links: {},
    },
    {
        nodeId: "n1",
        number: 2,
        values: {
            emailaddress1: "amon.schmid@example.invalid",
            firstname: "Lucas",
            lastname: "TDG-DXY32-Meier 2",
        },
        links: {},
    },
    {
        nodeId: "n2",
        number: 1,
        values: {
            new_name: "TDG-DXY32-Schäffer UG",
            new_beschreibung: "Repellendus corrupti suscipit eos impedit consectetur aperiam iste sequi. Debitis quis fuga sequi eaque natus eligendi.",
            new_eingang: "2026-11-23",
            new_kanal: 100000003,
            new_volumen: 268.94,
            new_wahrscheinlichkeit: 29.32,
        },
        links: {
            new_kundeid: {
                nodeId: "n1",
                number: 1,
            },
        },
    },
    {
        nodeId: "n2",
        number: 2,
        values: {
            new_name: "TDG-DXY32-Fahner, Dittmann und Emert",
            new_beschreibung: "Provident eveniet maxime accusamus vitae explicabo. Fugiat consectetur fugit provident natus adipisci laborum perspiciatis.",
            new_eingang: "2027-01-07",
            new_kanal: 100000003,
            new_volumen: 702.58,
            new_wahrscheinlichkeit: 40.8,
        },
        links: {
            new_kundeid: {
                nodeId: "n1",
                number: 1,
            },
        },
    },
    {
        nodeId: "n2",
        number: 3,
        values: {
            new_name: "TDG-DXY32-Zeidler, Belz und Esenwein",
            new_beschreibung: "Illo id ut cum. Beatae itaque quas itaque.",
            new_eingang: "2026-12-18",
            new_kanal: 100000003,
            new_volumen: 905.12,
            new_wahrscheinlichkeit: 79.8,
        },
        links: {
            new_kundeid: {
                nodeId: "n1",
                number: 2,
            },
        },
    },
    {
        nodeId: "n2",
        number: 4,
        values: {
            new_name: "TDG-DXY32-Hoffmann Gruppe",
            new_beschreibung: "Perferendis libero repudiandae hic numquam vero. Natus ut hic at hic.",
            new_eingang: "2026-11-18",
            new_kanal: 100000003,
            new_volumen: 877.12,
            new_wahrscheinlichkeit: 89.07,
        },
        links: {
            new_kundeid: {
                nodeId: "n1",
                number: 2,
            },
        },
    },
];
