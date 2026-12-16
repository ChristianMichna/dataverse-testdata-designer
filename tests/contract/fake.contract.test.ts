import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { describeDataverseContract } from "./dataverseContract";

describeDataverseContract("fake (demo environment)", () => Promise.resolve(createFakeDataverseClient()));
