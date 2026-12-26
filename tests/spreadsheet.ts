import { crc32, deflateRawSync } from "node:zlib";

/** A file that's packed already, with whatever size it should say it has. */
type Packed = { packed: Buffer; size: number };
const pack = (text: string) => ({
  packed: deflateRawSync(text),
  size: Buffer.byteLength(text),
  crc: crc32(text),
});

/** Zips files as MacroFactor does, with sizes of 0 everywhere but the list at the end. */
export function zip(files: Record<string, string | Packed>) {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const { packed, size, crc } =
      typeof content === "string" ? pack(content) : { ...content, crc: 0 };
    const sizes = Buffer.alloc(12);
    sizes.writeUInt32LE(crc, 0);
    sizes.writeUInt32LE(packed.length, 4);
    sizes.writeUInt32LE(size, 8);
    const common = Buffer.from([20, 0, 8, 0, 8, 0, 0, 0, 0, 0]);
    const length = Buffer.from([name.length, 0, 0, 0]);
    const before = [Buffer.from("PK\x03\x04"), common, Buffer.alloc(12), length];
    const file = Buffer.concat([
      ...[...before, Buffer.from(name), packed],
      ...[Buffer.from("PK\x07\x08"), sizes],
    ]);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    list.push(
      ...[Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), common, sizes],
      ...[length, place, Buffer.from(name)],
    );
    parts.push(file);
    at += file.length;
  }
  const listed = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06");
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(listed.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, listed, end]);
}

export type Cell = string | number | null;

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const LINKS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const safe = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** The files in a spreadsheet. Text is in a list that they share, as Excel writes it. */
export function parts(sheets: Record<string, Cell[][]>): Record<string, string> {
  const names = Object.keys(sheets);
  const strings: string[] = [];
  const files: Record<string, string> = {
    "xl/workbook.xml": `<workbook ${MAIN} xmlns:r="${LINKS}"><sheets>${names
      .map((name, n) => `<sheet name="${safe(name)}" sheetId="${n + 1}" r:id="r${n}"/>`)
      .join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${names
      .map((_, n) => `<Relationship Id="r${n}" Target="worksheets/sheet${n}.xml"/>`)
      .join("")}</Relationships>`,
  };
  for (const [n, name] of names.entries()) {
    const rows = sheets[name].map((cells, y) => {
      const filled = cells.map((cell, x) => {
        if (cell === null) return "";
        const place = `r="${String.fromCharCode(65 + x)}${y + 1}"`;
        if (typeof cell === "number") return `<c ${place}><v>${cell}</v></c>`;
        return `<c ${place} t="s"><v>${strings.push(cell) - 1}</v></c>`;
      });
      return `<row r="${y + 1}">${filled.join("")}</row>`;
    });
    files[`xl/worksheets/sheet${n}.xml`] =
      `<worksheet ${MAIN}><sheetData>${rows.join("")}</sheetData></worksheet>`;
  }
  files["xl/sharedStrings.xml"] = `<sst ${MAIN}>${strings
    .map((text) => `<si><t>${safe(text)}</t></si>`)
    .join("")}</sst>`;
  return files;
}

export const spreadsheet = (sheets: Record<string, Cell[][]>) => zip(parts(sheets));
