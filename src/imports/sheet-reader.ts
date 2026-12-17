import { inflateRawSync } from "node:zlib";

/**
 * Reads a spreadsheet into rows of strings without a third-party parser:
 * CSV/TSV as text, and .xlsx as a zip (local file headers + inflate) whose
 * sheet cells are resolved through the workbook's shared strings.
 */
export function isZip(buffer: Buffer): boolean {
  return buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

function unzipEntries(buffer: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0 && i > buffer.length - 66000; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return files;
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) files.set(name, Buffer.from(data));
    else if (method === 8) {
      try {
        files.set(name, inflateRawSync(data));
      } catch {
        // a directory or an entry we cannot read is simply skipped
      }
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}

function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? []) {
    const parts = [...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
    out.push(parts.join(""));
  }
  return out;
}

function columnIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, "").toUpperCase();
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function firstSheetPath(files: Map<string, Buffer>): string | undefined {
  if (files.get("xl/worksheets/sheet1.xml")) return "xl/worksheets/sheet1.xml";
  return [...files.keys()].find((name) => /^xl\/worksheets\/.+\.xml$/.test(name));
}

function readXlsx(buffer: Buffer): string[][] {
  const files = unzipEntries(buffer);
  const sheetPath = firstSheetPath(files);
  if (!sheetPath) throw new Error("The workbook has no worksheet");
  const shared = files.get("xl/sharedStrings.xml")
    ? sharedStrings(files.get("xl/sharedStrings.xml")!.toString("utf8"))
    : [];
  const sheet = files.get(sheetPath)!.toString("utf8");
  const rows: string[][] = [];
  for (const rowXml of sheet.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? []) {
    const cells: string[] = [];
    for (const cell of rowXml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
      const ref = /r="([A-Z]+\d+)"/.exec(cell)?.[1] ?? "";
      const type = /t="([^"]+)"/.exec(cell)?.[1];
      const value = /<v>([\s\S]*?)<\/v>/.exec(cell)?.[1];
      let text = "";
      if (type === "s") text = shared[Number(value ?? "0")] ?? "";
      else if (type === "inlineStr") text = decodeXml(/<t\b[^>]*>([\s\S]*?)<\/t>/.exec(cell)?.[1] ?? "");
      else text = value === undefined ? "" : decodeXml(value);
      const index = ref ? columnIndex(ref) : cells.length;
      while (cells.length < index) cells.push("");
      cells[index] = text.trim();
    }
    rows.push(cells);
  }
  return rows;
}

/** CSV with quoted fields, a BOM, or a semicolon delimiter (Arabic Excel). */
function readDelimited(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [",", ";", "\t"];
  const delimiter = candidates
    .map((d) => ({ d, n: (firstLine.match(new RegExp(`\\${d}`, "g")) ?? []).length }))
    .sort((a, b) => b.n - a.n)[0].d;
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell !== ""));
}

export function readSheet(input: { content?: string; base64?: string; fileName?: string }): string[][] {
  if (input.base64) {
    const buffer = Buffer.from(input.base64, "base64");
    return isZip(buffer) ? readXlsx(buffer) : readDelimited(buffer.toString("utf8"));
  }
  const content = input.content ?? "";
  if (/\.xlsx$/i.test(input.fileName ?? "") && /^[A-Za-z0-9+/=\s]+$/.test(content.slice(0, 64))) {
    const buffer = Buffer.from(content, "base64");
    if (isZip(buffer)) return readXlsx(buffer);
  }
  return readDelimited(content);
}
