/**
 * Reading the errors a host raises. Hosts differ in where they put the HTTP status, so the core looks in the
 * places PPTB and fetch-based hosts use, and falls back to the message.
 */

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The HTTP status of an error, or undefined when the host reports none. */
export function statusOf(error: unknown): number | undefined {
    if (!isRecord(error)) return undefined;
    const status = error.status ?? error.statusCode ?? (isRecord(error.response) ? error.response.status : undefined);
    return typeof status === "number" ? status : undefined;
}

/** A number is only read as a status when a word like status, HTTP or code stands before it: messages also quote lengths and generated values. */
const STATUS = (codes: string) => `(status|http|code)\\D{0,12}(${codes})\\b`;

/** What a host that reports no status code puts in the message when the service cannot answer. */
export const UNAVAILABLE_MESSAGE = new RegExp(`${STATUS("50[234]")}|service unavailable|bad gateway|gateway time-?out`, "i");

/** The same for a throttle (see the governor). */
export const THROTTLE_MESSAGE = new RegExp(`${STATUS("429")}|too many requests|requests exceeded`, "i");

const NO_ANSWER_MESSAGE = new RegExp(
    `time(d)?[ -]?out|ETIMEDOUT|ECONN\\w+|socket hang up|network error|request (was )?aborted|internal server error|${STATUS("5\\d\\d")}`,
    "i",
);

/**
 * True when the error does not say that Dataverse refused the write: a time-out, a server error, a lost
 * connection. The write may have happened, so sending it again could create a record twice. A 4xx answer is a refusal.
 * Without a status the message decides, and only for wording that says the service did not answer. A message that
 * merely holds a number (a length, a generated name) is a refusal: calling it uncertain would fail a whole batch for
 * the sake of one bad record.
 */
export function mayHaveWritten(error: unknown): boolean {
    const status = statusOf(error);
    if (status !== undefined) return status === 408 || status >= 500;
    const message = messageOf(error);
    return NO_ANSWER_MESSAGE.test(message) || UNAVAILABLE_MESSAGE.test(message);
}
