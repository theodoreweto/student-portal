// Minimal, dependency-free OOXML (.xlsx) writer and strict reader for the ATI
// Excel result workflow. Runs in Supabase Edge Runtime (Deno/Web Streams).
// No external modules, no macro execution, no XML entity expansion.

export interface XlsxStudent {
  studentId: string;
  studentName: string;
}

export interface GradeBand {
  grade: string;
  min: number;
}

export interface XlsxTemplateInput {
  sheetName: string;
  students: XlsxStudent[];
  statusOptions: string[];
  assessmentMax: number;
  examinationMax: number;
  gradeBands: GradeBand[];
  contextToken: string;
}

export interface XlsxCell {
  value: string;
  isFormula: boolean;
}

export interface XlsxRow {
  rowNumber: number;
  cells: Record<string, XlsxCell>;
}

export interface ParsedXlsx {
  rows: XlsxRow[];
  contextToken: string;
  sheetName: string;
  hasMacro: boolean;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeCharCode(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec: string) => safeCharCode(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function safeCharCode(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(value: string): Uint8Array {
  const clean = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

// CRC-32 for ZIP entries.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff]);
}

function u32(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

// Writes a ZIP archive with STORE entries (valid .xlsx, no compression needed).
function buildZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);
    const local = concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(checksum), u32(dataBytes.length), u32(dataBytes.length),
      u16(nameBytes.length), u16(0), nameBytes, dataBytes,
    ]);
    localParts.push(local);

    const central = concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(checksum), u32(dataBytes.length), u32(dataBytes.length),
      u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes,
    ]);
    centralParts.push(central);
    offset += local.length;
  }

  const centralSize = centralParts.reduce((s, c) => s + c.length, 0);
  const eocd = concat([
    u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(centralSize), u32(offset), u16(0),
  ]);
  return concat([...localParts, ...centralParts, eocd]);
}

function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function gradeFormula(cellRef: string, bands: GradeBand[]): string {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  let expr = `"${escapeXml(sorted[sorted.length - 1]?.grade || "F")}"`;
  for (let i = sorted.length - 2; i >= 0; i--) {
    expr = `IF(${cellRef}>=${sorted[i].min},"${escapeXml(sorted[i].grade)}",${expr})`;
  }
  return `IF(${cellRef}="","",${expr})`;
}

export function buildXlsxTemplate(input: XlsxTemplateInput): Uint8Array {
  const headers = [
    "Student ID", "Student Name", "Class Score", "Examination Score",
    "Examination Status", "Total Score", "Grade",
  ];
  const lastRow = input.students.length + 1;
  const statusList = input.statusOptions.map((s) => escapeXml(s)).join(",");
  const sheetName = input.sheetName.replace(/[\\/*?:[\]]/g, "").slice(0, 31) || "Results";

  const headerCells = headers.map((h, i) =>
    `<c r="${columnLetter(i)}1" s="1" t="inlineStr"><is><t>${escapeXml(h)}</t></is></c>`
  ).join("");

  const rowsXml = input.students.map((student, index) => {
    const r = index + 2;
    const totalFormula = `IF(E${r}="Present",C${r}+D${r},"")`;
    const grade = gradeFormula(`F${r}`, input.gradeBands);
    return `<row r="${r}">` +
      `<c r="A${r}" s="2" t="inlineStr"><is><t>${escapeXml(student.studentId)}</t></is></c>` +
      `<c r="B${r}" s="2" t="inlineStr"><is><t>${escapeXml(student.studentName)}</t></is></c>` +
      `<c r="C${r}" s="3"/>` +
      `<c r="D${r}" s="3"/>` +
      `<c r="E${r}" s="3" t="inlineStr"><is><t>Present</t></is></c>` +
      `<c r="F${r}" s="4" t="str"><f>${escapeXml(totalFormula)}</f><v></v></c>` +
      `<c r="G${r}" s="4" t="str"><f>${escapeXml(grade)}</f><v></v></c>` +
      `</row>`;
  }).join("");

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<dimension ref="A1:G${Math.max(2, lastRow)}"/>` +
    `<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="18" customHeight="1"/>` +
    `<cols>` +
    `<col min="1" max="1" width="18" customWidth="1"/>` +
    `<col min="2" max="2" width="30" customWidth="1"/>` +
    `<col min="3" max="4" width="16" customWidth="1"/>` +
    `<col min="5" max="5" width="20" customWidth="1"/>` +
    `<col min="6" max="7" width="15" customWidth="1"/>` +
    `</cols>` +
    `<sheetData><row r="1" ht="24" customHeight="1">${headerCells}</row>${rowsXml}</sheetData>` +
    `<autoFilter ref="A1:G${Math.max(2, lastRow)}"/>` +
    `<dataValidations count="3">` +
    `<dataValidation type="decimal" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="Invalid class score" error="Enter a class score between 0 and ${input.assessmentMax}." sqref="C2:C${Math.max(2, lastRow)}"><formula1>0</formula1><formula2>${input.assessmentMax}</formula2></dataValidation>` +
    `<dataValidation type="decimal" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="Invalid examination score" error="Enter an examination score between 0 and ${input.examinationMax}." sqref="D2:D${Math.max(2, lastRow)}"><formula1>0</formula1><formula2>${input.examinationMax}</formula2></dataValidation>` +
    `<dataValidation type="list" allowBlank="1" showDropDown="0" showInputMessage="1" showErrorMessage="1" errorTitle="Invalid examination status" error="Choose Present, Absent, Excused or Pending." sqref="E2:E${Math.max(2, lastRow)}"><formula1>"${statusList}"</formula1></dataValidation>` +
    `</dataValidations>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF4B2E83"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFD9D2E9"/></left><right style="thin"><color rgb="FFD9D2E9"/></right>` +
    `<top style="thin"><color rgb="FFD9D2E9"/></top><bottom style="thin"><color rgb="FFD9D2E9"/></bottom><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="5">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><protection locked="1"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyProtection="1"><protection locked="0"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><protection locked="1"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<workbookPr defaultThemeVersion="166925"/>` +
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="20000" windowHeight="12000"/></bookViews>` +
    `<sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
    `<definedNames><definedName name="ATI_Context">"${escapeXml(input.contextToken)}"</definedName></definedNames>` +
    `<calcPr calcId="191029" fullCalcOnLoad="1"/>` +
    `</workbook>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>ATI Result Upload Template</dc:title>` +
    `<dc:creator>ATI Student Portal</dc:creator>` +
    `<cp:lastModifiedBy>ATI Student Portal</cp:lastModifiedBy>` +
    `</cp:coreProperties>`;

  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">` +
    `<Application>Microsoft Excel</Application>` +
    `<DocSecurity>0</DocSecurity>` +
    `<ScaleCrop>false</ScaleCrop>` +
    `<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs>` +
    `<TitlesOfParts><vt:vector size="1" baseType="lpstr"><vt:lpstr>${escapeXml(sheetName)}</vt:lpstr></vt:vector></TitlesOfParts>` +
    `<Company>ATI</Company>` +
    `<LinksUpToDate>false</LinksUpToDate>` +
    `<SharedDoc>false</SharedDoc>` +
    `<HyperlinksChanged>false</HyperlinksChanged>` +
    `<AppVersion>16.0300</AppVersion>` +
    `</Properties>`;

  return buildZip([
    { name: "[Content_Types].xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
      `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
      `</Types>` },
    { name: "_rels/.rels", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
      `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
      `</Relationships>` },
    { name: "docProps/core.xml", content: coreXml },
    { name: "docProps/app.xml", content: appXml },
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>` },
    { name: "xl/styles.xml", content: stylesXml },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml },
  ]);
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  flags: number;
}

async function inflateRaw(data: Uint8Array, expectedSize: number): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data]).stream().pipeThrough(ds);
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  if (out.length > expectedSize) throw new Error("Decompressed size exceeds entry header.");
  return out;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function assertSafeXml(xml: string): void {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) {
    throw new Error("Unsafe XML content is not allowed.");
  }
}

function readXmlTag(content: string, tag: string): string {
  const match = content.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? match[1] : "";
}

function extractAttribute(tagText: string, name: string): string {
  const match = tagText.match(new RegExp(`\\b${name}="([^"]*)"`, "i"));
  return match ? decodeXmlEntities(match[1]) : "";
}

function readDefinedName(content: string, name: string): string {
  const re = /<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/gi;
  let m: RegExpExecArray | null;
  let fallback = "";
  const candidates: string[] = [];
  while ((m = re.exec(content))) {
    const attrs = m[1] || "";
    const attrName = extractAttribute(`<d ${attrs}>`, "name");
    const value = decodeXmlEntities(m[2] || "").replace(/^[\s"'`]+|[\s"'`]+$/g, "").trim();
    if (!value) continue;
    if (attrName === name) return value;
    candidates.push(value);
    if (!fallback && !value.includes("!") && !attrName.startsWith("_xlnm.")) fallback = value;
  }
  for (const v of candidates) {
    const cleaned = v.replace(/^[\s"'`]+|[\s"'`]+$/g, "");
    if (/^[A-Za-z0-9_\-]+=*$/.test(cleaned) && cleaned.length > 20) return cleaned;
  }
  const any = content.match(/[A-Za-z0-9_\-]{24,}={0,2}/);
  return any ? any[0] : fallback;
}

function parseSharedStrings(xml: string): string[] {
  assertSafeXml(xml);
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    const block = m[1] || "";
    const texts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(block))) texts.push(decodeXmlEntities(tm[1] || ""));
    // Fallback for plain <si><t> or unusual forms
    if (!texts.length) {
      const plain = readXmlTag(block, "t");
      if (plain) texts.push(decodeXmlEntities(plain));
    }
    out.push(texts.join(""));
  }
  return out;
}

export async function parseXlsx(
  bytes: Uint8Array,
  limits: { maxCompressed: number; maxUncompressed: number; maxEntries: number } = {
    maxCompressed: 5 * 1024 * 1024,
    maxUncompressed: 25 * 1024 * 1024,
    maxEntries: 150,
  },
): Promise<ParsedXlsx> {
  if (bytes.length < 22 || bytes.length > limits.maxCompressed) {
    throw new Error("The uploaded file is empty or exceeds the 5 MB size limit.");
  }
  if (readU32(bytes, 0) !== 0x04034b50) {
    throw new Error("The uploaded file is not a valid .xlsx workbook.");
  }
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (readU32(bytes, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("The .xlsx workbook is incomplete or corrupted.");

  const entryCount = readU16(bytes, eocdOffset + 10);
  const centralSize = readU32(bytes, eocdOffset + 12);
  const centralOffset = readU32(bytes, eocdOffset + 16);
  if (entryCount > limits.maxEntries || entryCount === 0) {
    throw new Error("The workbook contains too many parts or no readable sheets.");
  }
  if (centralOffset + centralSize > bytes.length) {
    throw new Error("The .xlsx workbook structure is invalid.");
  }

  const entries: ZipEntry[] = [];
  let p = centralOffset;
  for (let i = 0; i < entryCount; i++) {
    if (readU32(bytes, p) !== 0x02014b50) throw new Error("Invalid .xlsx directory entry.");
    const flags = readU16(bytes, p + 8);
    const method = readU16(bytes, p + 10);
    const compressedSize = readU32(bytes, p + 20);
    const uncompressedSize = readU32(bytes, p + 24);
    const nameLength = readU16(bytes, p + 28);
    const extraLength = readU16(bytes, p + 30);
    const commentLength = readU16(bytes, p + 32);
    const localOffset = readU32(bytes, p + 42);
    const name = decoder.decode(bytes.slice(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;

    if (name.includes("..") || name.startsWith("/") || name.includes("\\")) {
      throw new Error("The workbook contains an unsafe file path.");
    }
    if (/vbaProject|\.bin$|externalLink/i.test(name)) {
      throw new Error("Macro-enabled or linked workbooks are not accepted. Upload a plain .xlsx file.");
    }
    if (method !== 0 && method !== 8) throw new Error("Unsupported compression in .xlsx file.");
    if (uncompressedSize > limits.maxUncompressed) throw new Error("A workbook part exceeds the allowed size.");
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset, flags });
  }
  const totalUncompressed = entries.reduce((s, e) => s + e.uncompressedSize, 0);
  if (totalUncompressed > limits.maxUncompressed) throw new Error("Workbook exceeds the allowed expanded size.");

  const parts = new Map<string, string>();
  for (const entry of entries) {
    const nameLength = readU16(bytes, entry.localOffset + 26);
    const extraLength = readU16(bytes, entry.localOffset + 28);
    const dataStart = entry.localOffset + 30 + nameLength + extraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > bytes.length) throw new Error("Truncated .xlsx workbook part.");
    const raw = bytes.slice(dataStart, dataEnd);
    // Decrypted/encrypted Office documents use flags bit 0.
    if (entry.flags & 1) throw new Error("Password-protected .xlsx files are not accepted.");
    const inflated = entry.method === 8
      ? await inflateRaw(raw, entry.uncompressedSize)
      : raw;
    if (inflated.length !== entry.uncompressedSize) throw new Error("Corrupted .xlsx workbook part.");
    parts.set(entry.name, decoder.decode(inflated));
  }

  const workbookXml = parts.get("xl/workbook.xml") || "";
  if (!workbookXml) throw new Error("The uploaded file is not a valid .xlsx workbook.");
  assertSafeXml(workbookXml);
  const contextToken = readDefinedName(workbookXml, "ATI_Context");

  let sheetPath = "xl/worksheets/sheet1.xml";
  const relsXml = parts.get("xl/_rels/workbook.xml.rels") || "";
  if (relsXml) {
    assertSafeXml(relsXml);
    const sheetRel = relsXml.match(/<Relationship\b[^>]*Type="[^"]*\/worksheet"[^>]*>/i);
    if (sheetRel) {
      const target = extractAttribute(sheetRel[0], "Target");
      sheetPath = target.startsWith("/") ? target.replace(/^\//, "") : `xl/${target.replace(/^\.\//, "")}`;
    }
  }
  const sheetXml = parts.get(sheetPath);
  if (!sheetXml) throw new Error("The workbook has no readable results worksheet.");
  assertSafeXml(sheetXml);
  const sheetName = extractAttribute((workbookXml.match(/<sheet\b[^>]*>/i) || [""])[0], "name") || "Results";

  const sharedXml = parts.get("xl/sharedStrings.xml") || "";
  const sharedStrings = sharedXml ? parseSharedStrings(sharedXml) : [];

  const rows: XlsxRow[] = [];
  const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml))) {
    const rowNumber = Number(extractAttribute(`<row${rowMatch[1]}>`, "r"));
    if (!Number.isInteger(rowNumber) || rowNumber < 1 || rowNumber > 100000) continue;
    const cells: Record<string, XlsxCell> = {};
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[2]))) {
      const attrs = `<c${cellMatch[1]}>`;
      const ref = extractAttribute(attrs, "r");
      const col = ref.match(/^([A-Z]+)/);
      if (!col) continue;
      const body = cellMatch[2] || "";
      const type = extractAttribute(attrs, "t");
      const isFormula = /<f(?:\s[^>]*)?>/.test(body);
      let value = "";
      if (type === "inlineStr") {
        value = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? "";
        value = decodeXmlEntities(value);
      } else if (type === "s") {
        const idx = Number(readXmlTag(body, "v").trim());
        value = sharedStrings[idx] ?? "";
      } else {
        value = decodeXmlEntities(readXmlTag(body, "v").trim());
      }
      cells[col[1]] = { value: value.trim(), isFormula };
    }
    if (Object.keys(cells).length) rows.push({ rowNumber, cells });
  }

  return { rows, contextToken, sheetName, hasMacro: parts.has("xl/vbaProject.bin") };
}

export function encodeBase64(bytes: Uint8Array): string {
  return toBase64Url(bytes).replace(/-/g, "+").replace(/_/g, "/");
}
