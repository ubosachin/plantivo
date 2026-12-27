import zlib from "node:zlib";

import { sanitizeCsvCell } from "../console/console-helpers.js";

export type ReportCellValue = string | number | boolean | null | undefined;

export function buildSafeCsvBuffer(
  columns: Array<{ key: string; label: string }>,
  rows: Array<Record<string, ReportCellValue>>,
): Buffer {
  const lines: string[] = [];
  lines.push(columns.map((c) => sanitizeCsvCell(c.label)).join(","));
  for (const row of rows) {
    lines.push(columns.map((c) => sanitizeCsvCell(row[c.key])).join(","));
  }
  // Prepend UTF-8 BOM for consistent Excel UTF-8 decoding
  return Buffer.from(`\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function columnLetters(colIndex: number): string {
  let n = colIndex + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function buildWorksheetXml(
  columns: Array<{ key: string; label: string }>,
  rows: Array<Record<string, ReportCellValue>>,
): string {
  const rowXml: string[] = [];

  const headerCells = columns
    .map((col, ci) => {
      const ref = `${columnLetters(ci)}1`;
      return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(col.label)}</t></is></c>`;
    })
    .join("");
  rowXml.push(`<row r="1">${headerCells}</row>`);

  rows.forEach((row, ri) => {
    const rNum = ri + 2;
    const cells = columns
      .map((col, ci) => {
        const ref = `${columnLetters(ci)}${rNum}`;
        const rawVal = row[col.key];
        if (rawVal === null || rawVal === undefined) {
          return `<c r="${ref}" t="inlineStr"><is><t></t></is></c>`;
        }
        if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
          return `<c r="${ref}"><v>${rawVal}</v></c>`;
        }
        const rawStr = typeof rawVal === "boolean" ? (rawVal ? "true" : "false") : String(rawVal);
        // Protect spreadsheet cells against formula execution (=, +, -, @, tab, CR)
        const safeStr = /^[=+\-@\t\r]/.test(rawStr) ? `'${rawStr}` : rawStr;
        return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(safeStr)}</t></is></c>`;
      })
      .join("");
    rowXml.push(`<row r="${rNum}">${cells}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml.join("")}</sheetData>
</worksheet>`;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function buildZipArchive(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = zlib.crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // Deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc >>> 0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc >>> 0, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Generates a pure dependency-free OOXML (.xlsx) workbook buffer with formula-injection
 * protection and native ZIP compression via Node's built-in zlib.
 */
export function buildSafeXlsxBuffer(
  sheetTitle: string,
  columns: Array<{ key: string; label: string }>,
  rows: Array<Record<string, ReportCellValue>>,
): Buffer {
  const safeSheetName = escapeXml(sheetTitle.replace(/[\\/*?:[\]]/g, " ").slice(0, 31) || "Report");

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  return buildZipArchive([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rootRels, "utf8") },
    { name: "xl/workbook.xml", data: Buffer.from(workbookXml, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(workbookRels, "utf8") },
    {
      name: "xl/worksheets/sheet1.xml",
      data: Buffer.from(buildWorksheetXml(columns, rows), "utf8"),
    },
  ]);
}
