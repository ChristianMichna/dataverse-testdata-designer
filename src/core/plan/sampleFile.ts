/**
 * Small sample files for the "file" setting: a picture for an image column, or the content of an attachment
 * (a note's document, an e-mail attachment). Every file is valid and has the same length for every record of its
 * format, so whether it fits a column does not depend on the record. Only the colour of a picture changes.
 * Base64 and the checksums are written out here because core has no DOM and no host globals (no btoa, no Buffer).
 */
import type { FileFormat } from "./model";

export interface SampleFile {
    /** The bytes of the file as base64, the way Dataverse takes a file in a column. */
    content: string;
    mimeType: string;
    extension: string;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(bytes: Uint8Array): string {
    let out = "";
    for (let at = 0; at < bytes.length; at += 3) {
        const [a = 0, b = 0, c = 0] = [bytes[at], bytes[at + 1], bytes[at + 2]];
        const chunk = (a << 16) | (b << 8) | c;
        out += BASE64[(chunk >> 18) & 63] ?? "";
        out += BASE64[(chunk >> 12) & 63] ?? "";
        out += at + 1 < bytes.length ? (BASE64[(chunk >> 6) & 63] ?? "") : "=";
        out += at + 2 < bytes.length ? (BASE64[chunk & 63] ?? "") : "=";
    }
    return out;
}

const bytesOfText = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
    let a = 1;
    let b = 0;
    for (const byte of bytes) {
        a = (a + byte) % 65521;
        b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
}

const uint32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

function chunk(type: string, data: number[]): number[] {
    const body = [...bytesOfText(type), ...data];
    return [...uint32(data.length), ...body, ...uint32(crc32(Uint8Array.from(body)))];
}

const PICTURE_SIZE = 16;

/** A PNG picture of one colour, stored without compression so that it needs no encoder: 16 x 16 pixels, RGB. */
function png(colorSeed: number): Uint8Array {
    const hue = (colorSeed * 67) % 360;
    const [r, g, b] = hslToRgb(hue, 0.55, 0.55);
    const scanline = [0, ...Array.from({ length: PICTURE_SIZE }, () => [r, g, b]).flat()];
    const raw = Uint8Array.from(Array.from({ length: PICTURE_SIZE }, () => scanline).flat());
    const length = raw.length;
    const zlib = [0x78, 0x01, 0x01, length & 0xff, length >> 8, ~length & 0xff, (~length >> 8) & 0xff, ...raw, ...uint32(adler32(raw))];
    const header = [...uint32(PICTURE_SIZE), ...uint32(PICTURE_SIZE), 8, 2, 0, 0, 0];
    return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk("IHDR", header), ...chunk("IDAT", zlib), ...chunk("IEND", [])]);
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
    const a = saturation * Math.min(lightness, 1 - lightness);
    const channel = (n: number) => {
        const k = (n + hue / 30) % 12;
        return Math.round(255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [channel(0), channel(8), channel(4)];
}

const TEXT = "Testdata file\nCreated by the Dataverse Testdata Designer.\nThe content is made up.\n";
const CSV = "id,name,value\n1,Alpha,10\n2,Beta,20\n3,Gamma,30\n";

/** A one-page PDF with a line of text; the cross-reference table is computed, so every offset is right. */
function pdf(): Uint8Array {
    const stream = "BT /F1 18 Tf 72 720 Td (Testdata file) Tj ET";
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let text = "%PDF-1.4\n";
    const offsets = objects.map((body, index) => {
        const at = text.length;
        text += `${String(index + 1)} 0 obj\n${body}\nendobj\n`;
        return at;
    });
    const xref = text.length;
    text += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
    text += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
    text += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
    return bytesOfText(text);
}

const FORMATS: Record<FileFormat, { mimeType: string; make: (colorSeed: number) => Uint8Array }> = {
    png: { mimeType: "image/png", make: png },
    txt: { mimeType: "text/plain", make: () => bytesOfText(TEXT) },
    csv: { mimeType: "text/csv", make: () => bytesOfText(CSV) },
    pdf: { mimeType: "application/pdf", make: pdf },
};

/** The type and extension of the sample files of a format, without making a file. */
export function fileType(format: FileFormat): { mimeType: string; extension: string } {
    return { mimeType: FORMATS[format].mimeType, extension: format };
}

/** A sample file of the format; `variant` (the record number) picks the colour of a picture. */
export function sampleFile(format: FileFormat, variant: number): SampleFile {
    const { mimeType, make } = FORMATS[format];
    return { content: toBase64(make(variant)), mimeType, extension: format };
}

const lengths = new Map<FileFormat, number>();

/** The length of the base64 text of every sample file of the format, which is what a text column has to hold. */
export function sampleFileLength(format: FileFormat): number {
    let length = lengths.get(format);
    if (length === undefined) lengths.set(format, (length = sampleFile(format, 1).content.length));
    return length;
}
