import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { describeDataverseContract } from "./dataverseContract";
import { describeWriteContract } from "./writeContract";

describeDataverseContract("fake (demo environment)", () => Promise.resolve(createFakeDataverseClient()));

describeWriteContract("fake (demo environment)", () => {
    const writer = createFakeDataverseWriter();
    return Promise.resolve({
        writer,
        client: createFakeDataverseClient(undefined, writer),
        remove: (_table, id) => Promise.resolve(void writer.records.delete(id)),
        read: (_table, id, column) => {
            const record = writer.records.get(id);
            return Promise.resolve(column === "statecode" ? record?.state : record?.values[column]);
        },
        countWhere: (table, column, value) =>
            Promise.resolve([...writer.records.values()].filter((r) => r.table === table && r.values[column] === value).length),
    });
});
