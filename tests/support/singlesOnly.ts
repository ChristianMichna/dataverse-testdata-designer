import type { FakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { DataverseWriter } from "../../src/core/ports";

/** The fake writer without its many-at-once methods: what the PPTB VS Code extension offers. */
export const singlesOnly = (writer: FakeDataverseWriter): DataverseWriter => ({
    create: (table, record, headers) => writer.create(table, record, headers),
    update: (table, id, record, headers) => writer.update(table, id, record, headers),
    delete: (table, id, headers) => writer.delete(table, id, headers),
    execute: (action, headers) => writer.execute(action, headers),
    associate: (link) => writer.associate(link),
});
