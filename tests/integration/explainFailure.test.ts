/**
 * Dataverse's error texts are long and technical; the run puts each failure into a class, so the tool can say what
 * probably happened and what to do. Texts are the wording Dataverse and the hosts really use.
 */
import { describe, expect, it } from "vitest";
import { NOT_SENT } from "../../src/core/run/batching";
import { failureKind } from "../../src/core/run";

describe("the class of a failed record", () => {
    it.each([
        ["Principal user (Id=1b0c, type=8, roleCount=2, privilegeCount=612, accessMode=0), is missing prvCreateContact privilege (Id=2f3a)", "privilege"],
        ["SecLib::AccessCheckEx failed. Returned hr = -2147220970 on UserId: 1b0c and ObjectTypeCode: 2", "privilege"],
        [
            "A record that has the attribute values Last Name, First Name already exists. The entity key Contact Key requires that this set of attributes contains unique values.",
            "duplicate",
        ],
        ["Duplicate record found.", "duplicate"],
        ["account With Id = 6f1b4a90-1111-2222-3333-444455556666 Does Not Exist", "missing-record"],
        ["Required field 'Last Name' is missing", "required"],
        ["Attribute 'lastname' cannot be null", "required"],
        ["Unexpected exception from plug-in (Execute): Contoso.Plugins.CheckName: System.InvalidPluginExecutionException: Name is too long", "plugin"],
        ["Business Process Error: Please fill in the phone number", "plugin"],
        ["The maximum length for the column new_name is 100 but the value has 140 characters", "value"],
        ["Error identified in Payload provided by the user for Entity :'contact', For Attribute :'birthdate'", "value"],
        ["Value was out of range for the option set column", "value"],
        ["The statuscode 7 is not valid for statecode 0", "status"],
        ["Number of requests exceeded the limit of 6000 over time window of 300 seconds.", "throttle"],
        ["Request failed with HTTP 429", "throttle"],
        ["HTTP 503 Service Unavailable", "unavailable"],
        ["connect ETIMEDOUT 20.50.1.1:443", "unavailable"],
        ["Unexpected exception from plug-in (Execute): Contoso.Orders: duplicate order number", "plugin"],
        ["Unexpected exception from plug-in (Execute): Contoso.Orders: the user lacks privilege to approve", "plugin"],
        ["Unexpected exception from plug-in (Execute): Contoso.Orders: timed out calling the external service", "plugin"],
        [NOT_SENT, "stopped"],
    ])("%s -> %s", (message, kind) => {
        expect(failureKind(message)).toBe(kind);
    });

    it("has no class for a text it does not know, and for an empty one", () => {
        expect(failureKind("Something nobody has seen before happened")).toBeNull();
        expect(failureKind("")).toBeNull();
        // A host's generic wording for an HTTP answer says nothing about the record's status.
        expect(failureKind("Request failed with status code 400")).toBeNull();
    });
});
