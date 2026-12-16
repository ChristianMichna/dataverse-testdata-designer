/** Small, defensive readers for raw Web API metadata objects. */
export type Raw = Record<string, unknown>;

interface LabelShape {
    UserLocalizedLabel?: { Label?: string } | null;
    LocalizedLabels?: Array<{ Label?: string }>;
}

/** Reads a Dataverse Label object; falls back when it is empty. */
export function readLabel(value: unknown, fallback: string): string {
    const label = value as LabelShape | undefined | null;
    return label?.UserLocalizedLabel?.Label || label?.LocalizedLabels?.[0]?.Label || fallback;
}

export function str(record: Raw, key: string): string {
    const v = record[key];
    return typeof v === "string" ? v : "";
}

export function strOrNull(record: Raw, key: string): string | null {
    const v = record[key];
    return typeof v === "string" && v !== "" ? v : null;
}

export function num(record: Raw, key: string, fallback: number): number {
    return numOrNull(record, key) ?? fallback;
}

export function numOrNull(record: Raw, key: string): number | null {
    const v = record[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Booleans may be plain or managed properties ({ Value: true, CanBeChanged: … }). */
export function bool(record: Raw, key: string): boolean {
    const v = record[key];
    if (typeof v === "boolean") return v;
    if (v && typeof v === "object" && "Value" in v) return Boolean(v.Value);
    return false;
}

/** Enum-like managed values such as AttributeTypeName or RequiredLevel: { Value: "…" }. */
export function enumValue(record: Raw, key: string): string {
    const v = record[key];
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && "Value" in v) return String(v.Value);
    return "";
}

export function entity(response: unknown, url: string): Raw {
    if (response === null || typeof response !== "object" || Array.isArray(response)) throw new Error(`Unexpected response for ${url}: expected an object.`);
    return response as Raw;
}

export function collection(response: unknown, url: string): Raw[] {
    const value = (response as { value?: unknown } | null)?.value;
    if (!Array.isArray(value)) throw new Error(`Unexpected response for ${url}: expected a collection.`);
    return value as Raw[];
}
