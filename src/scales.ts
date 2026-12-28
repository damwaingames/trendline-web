/** The scales they've used, by name, and what renaming one changes. */
import { isSameName } from "./calendar";
import type { Day } from "./days";
import type { Change, Changes, Days, Rename, Source } from "./records";

/** Another tab has changed the scales, so nothing's saved. It says what to do. */
export class ScalesChanged extends Error {}
/** Whether a scale has been renamed since `seen`, or they've restored other ones. */
export const areRenamed = (seen: readonly Rename[], now: readonly Rename[]) =>
  JSON.stringify(seen) !== JSON.stringify(now);

const isScale = ({ method }: Source) => method === "scale";

/**
 * What a scale was first called, and when it was first renamed. No two scales have the
 * same both, and neither changes with a new name.
 */
function originOf(renamed: readonly Rename[], device: string) {
  const origin = { first: device, renamed_at: renamed.length };
  for (let n = renamed.length - 1; n >= 0; n--) {
    // Another scale had this name until then.
    if (renamed[n].from === origin.first) break;
    if (renamed[n].to === origin.first) {
      origin.first = renamed[n].from;
      origin.renamed_at = n;
    }
  }
  return origin;
}

/**
 * The names of the scales they've used, most recent first. If a day has readings from two,
 * it goes by what they were first called, so that a new name can't change which one is
 * used for macros.
 */
export function scalesIn(days: Days, renamed: readonly Rename[]): string[] {
  const names = [...days]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .flatMap(([, { body_fat = [] }]) =>
      body_fat
        .filter(isScale)
        .map(({ device }) => ({ device, ...originOf(renamed, device) }))
        .sort((a, b) =>
          a.first === b.first
            ? a.renamed_at - b.renamed_at
            : a.first < b.first
              ? -1
              : 1,
        )
        .map(({ device }) => device),
    );
  return [...new Set(names)];
}

/** What a scale is called after those, or null if it's now another scale's name. */
export function nameAfter(renames: readonly Rename[], device: string): string | null {
  let name = device;
  for (const { from, to } of renames) {
    if (from === name) name = to;
    else if (isSameName(to, name)) return null;
  }
  return name;
}

/**
 * What another tab has renamed since this one last read everything. It's nothing if a
 * backup has been restored since, as those are other names.
 */
export function renamesSince(
  seen: readonly Rename[],
  now: readonly Rename[],
): readonly Rename[] {
  const isAfter = seen.every(
    ({ from, to }, n) => now[n]?.from === from && now[n].to === to,
  );
  return isAfter ? now.slice(seen.length) : [];
}

/**
 * So that something typed under an old name goes to the same scale. It throws if that's
 * now another scale's name.
 */
export function withNewNames(changes: Changes, renames: readonly Rename[]): Changes {
  if (!renames.length) return changes;
  const rename = <Each extends Source>(each: Each): Each => {
    if (!isScale(each)) return each;
    const device = nameAfter(renames, each.device);
    if (device === null) {
      throw new ScalesChanged(
        `Another scale is called ${each.device} now, so nothing was saved. Give this one another name.`,
      );
    }
    return { ...each, device };
  };
  return new Map(
    [...changes].map(([day, change]) => {
      const next: Change = { ...change };
      if (change.body_fat) next.body_fat = change.body_fat.map(rename);
      if (change.without) next.without = change.without.map(rename);
      return [day, next];
    }),
  );
}

/** Why a scale can't have a name, or "". Sharing one would mix two scales' readings. */
export function refuseName(scales: readonly string[], { from, to }: Rename): string {
  if (!to) return "Give it a name, like Bathroom.";
  const other = scales.find((name) => name !== from && isSameName(name, to));
  return other === undefined
    ? ""
    : `Another scale is already called ${other}. Sharing a name would mix their readings.`;
}

/** Every reading from a scale, under its new name. */
export function renameChanges(days: Days, { from, to }: Rename): Changes {
  const old: Source = { method: "scale", device: from };
  const changes = new Map<Day, Change>();
  for (const [day, { body_fat = [] }] of days) {
    const fat = body_fat.find((fat) => isScale(fat) && fat.device === from);
    if (fat) changes.set(day, { body_fat: [{ ...fat, device: to }], without: [old] });
  }
  return changes;
}
