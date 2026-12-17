import type { FakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { DataverseWriter } from "../../src/core/ports";

/** The fake writer without its many-at-once methods: what the PPTB VS Code extension offers. */
export const singlesOnly = (writer: FakeDataverseWriter): DataverseWriter => ({
    create: (table, record) => writer.create(table, record),
    update: (table, id, record) => writer.update(table, id, record),
    execute: (action) => writer.execute(action),
    associate: (link) => writer.associate(link),
});
