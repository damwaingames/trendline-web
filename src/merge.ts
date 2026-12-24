/** What adding entries from a file would change, wherever the file is from. */
import type { Day } from "./days";
import type { Changes, Days, Logged } from "./records";

export interface Merge {
  /** How many days aren't here at all. */
  added: number;
  /** How many days here are missing something that the file has. */
  filled: number;
  /** How many days have a different weight or calories here. */
  differ: number;
  /** What to save to only add what's missing. */
  mine: Changes;
  /** What to save to use the file's where they differ too. */
  theirs: Changes;
}

export function merge(here: Days, file: Days): Merge {
  const found = { added: 0, filled: 0, differ: 0 };
  const mine = new Map<Day, Partial<Logged>>();
  const theirs = new Map<Day, Partial<Logged>>();
  for (const [day, logged] of file) {
    const old = here.get(day);
    const missing: Partial<Logged> = {};
    const different: Partial<Logged> = {};
    for (const name of ["weight_kg", "kcal"] as const) {
      const value = logged[name];
      const before = old?.[name] ?? null;
      if (value === null || value === before) continue;
      (before === null ? missing : different)[name] = value;
    }
    const fills = Object.keys(missing).length > 0;
    const differs = Object.keys(different).length > 0;
    if (!old) found.added += 1;
    else if (fills) found.filled += 1;
    if (differs) found.differ += 1;
    if (fills) mine.set(day, missing);
    if (fills || differs) theirs.set(day, { ...missing, ...different });
  }
  return { ...found, mine, theirs };
}
