import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { describeDataverseContract } from "./dataverseContract";
import { describeWriteContract } from "./writeContract";

describeDataverseContract("fake (demo environment)", () => Promise.resolve(createFakeDataverseClient()));

describeWriteContract("fake (demo environment)", () => {
    const writer = createFakeDataverseWriter();
    return Promise.resolve({ writer, remove: (_table, id) => Promise.resolve(void writer.records.delete(id)) });
});
