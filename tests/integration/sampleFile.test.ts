/** The sample files a "file" setting writes: real, valid files of the format, small, and the same size for every record. */
import { crc32, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { sampleFile, sampleFileLength } from "../../src/core/generate";
import { FILE_FORMATS, type FileFormat } from "../../src/core/plan";

const bytesOf = (format: FileFormat, color = 1) => Buffer.from(sampleFile(format, color).content, "base64");

describe("sample files", () => {
    it("makes a png that a reader can take apart: signature, chunks with correct checksums and the pixels", () => {
        const png = bytesOf("png", 5);
        expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const chunks: Record<string, Buffer> = {};
        for (let at = 8; at < png.length;) {
            const length = png.readUInt32BE(at);
            const type = png.toString("latin1", at + 4, at + 8);
            const data = png.subarray(at + 8, at + 8 + length);
            expect(png.readUInt32BE(at + 8 + length), `checksum of ${type}`).toBe(crc32(png.subarray(at + 4, at + 8 + length)));
            chunks[type] = data;
            at += length + 12;
        }
        expect(Object.keys(chunks)).toEqual(["IHDR", "IDAT", "IEND"]);
        expect([chunks.IHDR?.readUInt32BE(0), chunks.IHDR?.readUInt32BE(4)]).toEqual([16, 16]);
        const pixels = inflateSync(chunks.IDAT ?? Buffer.alloc(0));
        expect(pixels.length).toBe(16 * (1 + 16 * 3));
    });

    it("gives records different pictures, and every format the same length for every record", () => {
        expect(sampleFile("png", 1).content).not.toBe(sampleFile("png", 2).content);
        for (const format of FILE_FORMATS) {
            expect(sampleFile(format, 7).content.length).toBe(sampleFileLength(format));
            expect(sampleFile(format, 8).content.length).toBe(sampleFileLength(format));
        }
    });

    it("names the type and extension of the file", () => {
        expect(FILE_FORMATS.map((f) => [f, sampleFile(f, 1).mimeType, sampleFile(f, 1).extension])).toEqual([
            ["png", "image/png", "png"],
            ["txt", "text/plain", "txt"],
            ["csv", "text/csv", "csv"],
            ["pdf", "application/pdf", "pdf"],
        ]);
    });

    it("makes text, csv and pdf files that read as what they are", () => {
        expect(bytesOf("txt").toString("utf8")).toContain("Testdata");
        expect(bytesOf("csv").toString("utf8").split("\n")[0]).toBe("id,name,value");
        const pdf = bytesOf("pdf").toString("latin1");
        expect(pdf.startsWith("%PDF-1.4")).toBe(true);
        expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
        // The cross-reference table points at the objects: each offset starts with "<n> 0 obj".
        const table = pdf.slice(pdf.indexOf("xref"));
        const offsets = [...table.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
        expect(offsets.length).toBeGreaterThan(0);
        offsets.forEach((offset, index) => expect(pdf.slice(offset).startsWith(`${String(index + 1)} 0 obj`)).toBe(true));
        expect(pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)?.[1])).startsWith("xref")).toBe(true);
    });
});
