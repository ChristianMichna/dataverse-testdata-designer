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
