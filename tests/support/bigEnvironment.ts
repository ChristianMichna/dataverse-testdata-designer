/**
 * Environments of realistic size for performance tests: real Dataverse orgs hold thousands of tables,
 * and a table like account has hundreds of columns.
 */
import { demoEnvironment, type RawEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { A, entityDefinition } from "../../src/adapters/fake/fixtures/rawBuilders";

/** The demo environment plus `count` custom tables named "Zeta Table 0000" …, which sort after every demo table. */
export function withManyTables(count: number, env: RawEnvironment = demoEnvironment): RawEnvironment {
    const pad = (i: number) => String(i).padStart(4, "0");
    const extra = Array.from({ length: count }, (_, i) =>
        entityDefinition({
            logicalName: `new_zeta${pad(i)}`,
            displayName: `Zeta Table ${pad(i)}`,
            entitySetName: `new_zeta${pad(i)}s`,
            primaryName: "new_name",
            custom: true,
            objectTypeCode: 20000 + i,
        }),
    );
    const attributes = Object.fromEntries(
        extra.map((_, i) => [`new_zeta${pad(i)}`, [A.id(`new_zeta${pad(i)}id`, "Id"), A.text("new_name", "Name", 100, { primaryName: true })]]),
    );
    return { ...env, entityDefinitions: [...env.entityDefinitions, ...extra], attributes: { ...env.attributes, ...attributes } };
}

/** The demo environment where `table` gets `count` more columns named "Wide column 0000" … (text, number, choice in turn). */
export function withWideTable(table: string, count: number, env: RawEnvironment = demoEnvironment): RawEnvironment {
    const pad = (i: number) => String(i).padStart(4, "0");
    const wide = Array.from({ length: count }, (_, i) => {
        const name = `new_wide${pad(i)}`;
        const display = `Wide column ${pad(i)}`;
        if (i % 3 === 0) return A.text(name, display, 100);
        if (i % 3 === 1) return A.integer(name, display, 0, 100);
        return A.choice(name, display, [
            [1, "A"],
            [2, "B"],
            [3, "C"],
        ]);
    });
    return { ...env, attributes: { ...env.attributes, [table]: [...(env.attributes[table] ?? []), ...wide] } };
}
