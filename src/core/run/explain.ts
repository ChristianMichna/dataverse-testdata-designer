/**
 * Putting the text of a failed record into a class, so the tool can say what probably happened and what to do.
 * The classes come from the wording Dataverse and the hosts use; a text that fits none has no class and is shown as it is.
 */
import { mayHaveWritten, THROTTLE_MESSAGE } from "../errors";
import { NOT_SENT } from "./batching";

type FailureKind = "privilege" | "duplicate" | "missing-record" | "required" | "plugin" | "value" | "status" | "throttle" | "unavailable" | "stopped";

/** Checked in this order: a plug-in's message can quote anything, so it comes before the classes it could mimic. */
const BY_WORDING: ReadonlyArray<readonly [FailureKind, RegExp]> = [
    ["privilege", /prv[A-Z]\w+ privilege|missing .*privilege|privilege|SecLib::AccessCheckEx|access is denied/i],
    ["duplicate", /duplicate|already exists|0x80040237|0x80060892|unique (key|values)/i],
    ["plugin", /plug-?in|business (process|rule)|InvalidPluginExecution/i],
    ["missing-record", /with id\s*=.*does not exist|0x80040217|record.*not found/i],
    ["required", /required (field|attribute|column)|is required|cannot be null|must have a value|0x8004431a/i],
    ["status", /state ?code|status ?code|status reason|state transition/i],
    [
        "value",
        /maximum length|too long|exceeds|out of range|outside the (valid )?range|not (a )?valid|invalid (value|format|option)|error identified in payload|cannot be (converted|parsed)/i,
    ],
];

/** The class of a failure message, or null when it fits none. */
export function failureKind(message: string): FailureKind | null {
    if (message === NOT_SENT) return "stopped";
    if (THROTTLE_MESSAGE.test(message)) return "throttle";
    if (message !== "" && mayHaveWritten(message)) return "unavailable";
    return BY_WORDING.find(([, wording]) => wording.test(message))?.[0] ?? null;
}
