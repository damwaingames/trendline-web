/** What adding entries from a file would change, wherever the file is from. */
import type { Day } from "./days";
import {
  AMOUNTS,
  type BodyFat,
  type Changes,
  type Days,
  isEmpty,
  isSameSource,
  isSameSpan,
  type Logged,
} from "./records";

export interface Merge {
  /** Days that aren't here at all. */
  added: Changes;
  /** What days here are missing that the file has. */
  filled: Changes;
  /** What the file has instead of something that's here. */
  different: Changes;
  /** What to save to only add what's missing. */
  mine: Changes;
  /** What to save to use the file's where they differ too. */
  theirs: Changes;
}

/** What the file has that a day here doesn't, and what's different. */
function compare(here: Logged | undefined, file: Logged) {
  const missing: Partial<Logged> = {};
  const different: Partial<Logged> = {};
  for (const name of AMOUNTS) {
    const value = file[name] ?? null;
    const before = here?.[name] ?? null;
    if (value === null || value === before) continue;
    (before === null ? missing : different)[name] = value;
  }
  const add = (to: Partial<Logged>, fat: BodyFat) => {
    to.body_fat = [...(to.body_fat ?? []), fat];
  };
  for (const fat of file.body_fat ?? []) {
    const before = here?.body_fat?.find((old) => isSameSource(old, fat));
    if (!before) add(missing, fat);
    else if (!isSameSpan(before, fat)) add(different, fat);
  }
  return { missing, different };
}

export function merge(here: Days, file: Days): Merge {
  const added = new Map<Day, Partial<Logged>>();
  const filled = new Map<Day, Partial<Logged>>();
  const differing = new Map<Day, Partial<Logged>>();
  const theirs = new Map<Day, Partial<Logged>>();
  for (const [day, logged] of file) {
    const old = here.get(day);
    const { missing, different } = compare(old, logged);
    if (!isEmpty(missing)) (old ? filled : added).set(day, missing);
    if (!isEmpty(different)) differing.set(day, different);
    const all = { ...missing, ...different };
    const body_fat = [...(missing.body_fat ?? []), ...(different.body_fat ?? [])];
    if (body_fat.length) all.body_fat = body_fat;
    if (!isEmpty(all)) theirs.set(day, all);
  }
  const mine = new Map([...added, ...filled]);
  return { added, filled, different: differing, mine, theirs };
}
