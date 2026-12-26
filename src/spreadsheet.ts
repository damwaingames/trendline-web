/** Reading sheets from an .xlsx file. */
import { addDays } from "./days";
import { Problem } from "./files";
import type { Table } from "./rows";
import { openZip } from "./zip";

/** Whoever asks for a sheet knows which days it can have. */
type Sheet = Omit<Table, "last">;

/** For attributes that point to another file in the zip. */
const LINKS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function parse(xml: string | null): Document {
  const found = new DOMParser().parseFromString(xml ?? "", "application/xml");
  if (found.querySelector("parsererror")) throw new Error("It isn't XML");
  return found;
}

const all = (within: Document | Element, name: string) => [
  ...within.getElementsByTagNameNS("*", name),
];
/** Text can be in parts, with a style for each. */
const textIn = (element: Element) =>
  all(element, "t")
    .map((part) => part.textContent)
    .join("");

function readCell(cell: Element, strings: string[]): string {
  const type = cell.getAttribute("t");
  if (type === "inlineStr") return textIn(cell);
  const value = all(cell, "v")[0]?.textContent ?? "";
  if (type !== "s") return value;
  if (!(value in strings)) throw new Error("Its text isn't there");
  return strings[Number(value)];
}

/** "B2" is in the second column, so it's 1. */
function columnOf(place: string): number {
  const letters = /^([A-Z]{1,3})\d+$/.exec(place)?.[1];
  if (!letters) throw new Error("It isn't in a column");
  return [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

/** Rows and cells with nothing in them can be left out of the file. */
function readRows(sheet: Document, strings: string[]): Table["rows"] {
  let number = 0;
  return all(sheet, "row").map((row) => {
    number = Number(row.getAttribute("r") ?? number + 1);
    const cells: string[] = [];
    for (const cell of all(row, "c")) {
      const place = cell.getAttribute("r");
      cells[place ? columnOf(place) : cells.length] = readCell(cell, strings).trim();
    }
    return { number, cells: Array.from(cells, (cell) => cell ?? "") };
  });
}

async function readAll(file: ArrayBuffer, names: string[]): Promise<Sheet[]> {
  const read = openZip(file);
  const workbook = parse(await read("xl/workbook.xml"));
  const links = all(parse(await read("xl/_rels/workbook.xml.rels")), "Relationship");
  const shared = await read("xl/sharedStrings.xml");
  const strings = shared === null ? [] : all(parse(shared), "si").map(textIn);
  // Dates are numbers of days. Some Macs' spreadsheets count from another one.
  const [settings] = all(workbook, "workbookPr");
  const from = /^(1|true)$/.test(settings?.getAttribute("date1904") ?? "")
    ? "1904-01-01"
    : "1899-12-30";
  const toDay = (cell: string) =>
    /^\d{1,5}(\.\d+)?$/.test(cell) ? addDays(from, Math.floor(Number(cell))) : cell;
  const tables: Sheet[] = [];
  for (const sheet of all(workbook, "sheet")) {
    const name = sheet.getAttribute("name") ?? "";
    if (!names.includes(name)) continue;
    const id = sheet.getAttributeNS(LINKS, "id");
    const target = links
      .find((link) => link.getAttribute("Id") === id)
      ?.getAttribute("Target");
    const path = target?.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const rows = readRows(parse(await read(path)), strings);
    tables.push({ sheet: name, rows, toDay });
  }
  return tables;
}

/** The sheets with these names, without any that aren't there. */
export async function readSheets(file: ArrayBuffer, names: string[]): Promise<Sheet[]> {
  try {
    return await readAll(file, names);
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem("It isn't a spreadsheet this app can read, or it's damaged.");
  }
}
