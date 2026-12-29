/** Reading days from a file, whichever app it's from. */
import { readCronometer } from "./cronometer";
import { readCsv } from "./csv";
import { addDays, dayOf, MOST_AHEAD, today } from "./days";
import { isZip, Problem, readFile } from "./files";
import { readMacroFactor } from "./macrofactor";
import { type History, readTables } from "./rows";
import { notesOn } from "./sources";

async function read(text: string, bytes: ArrayBuffer, file: File): Promise<History> {
  if (isZip(text)) return readMacroFactor(bytes, file.name, today());
  const rows = readCsv(text);
  // It's 0 if the device doesn't know, as on some phones.
  const modified = file.lastModified ? dayOf(new Date(file.lastModified)) : null;
  return (
    readCronometer(rows, modified, today()) ??
    readTables([{ rows, last: addDays(today(), MOST_AHEAD) }])
  );
}

export const readHistory = (file: File) =>
  readFile<History>(file, "import", async (text, bytes) => {
    const history = await read(text, bytes, file);
    const { days, breaks, unsourced, estimates, unsided } = history;
    if (
      ![days, unsourced, estimates].some(({ size }) => size) &&
      ![breaks, unsided].some(({ length }) => length)
    ) {
      throw new Problem(
        ["There's nothing in it to import.", ...notesOn(history)].join(" "),
      );
    }
    return history;
  });
