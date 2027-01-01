/** Everything the app saves, in IndexedDB. */
import { hold } from "./busy";
import { withoutAsking } from "./calendar";
import type { Day } from "./days";
import {
  type Calendar,
  type Changes,
  type Chosen,
  type Days,
  isEmpty,
  isReplacedBy,
  type Logged,
  NO_CALENDAR,
  type Records,
  type Rename,
  type Settings,
  UNTOUCHED,
  USUAL_HOME,
  type Week,
  withChange,
} from "./records";
import { Refused } from "./saving";
import {
  areRenamed,
  refuseName,
  renameChanges,
  renamesSince,
  scalesIn,
  withNewNames,
} from "./scales";

const NAME = "trendline";
const VERSION = 10;
// These are all kept in the settings store. The last three are about this browser, so they
// aren't in backups.
const SETTINGS = "settings";
const CALENDAR = "calendar";
const RENAMED = "renamed scales";
const HOME = "home";
const LAST_BACKUP = "last backup";
const NO_INSTALL = "don't suggest installing";
const NO_SHORTCUTS = "no keyboard shortcuts";

type SavedDay = Logged & { date: Day };

/**
 * Brings a database from any older version up to this one. To change it, add 1 to
 * VERSION and another step here. Never edit a step that's been live, as it won't run
 * again for anyone who's had it.
 */
function upgrade(database: IDBDatabase, saved: IDBTransaction, from: number) {
  if (from < 1) {
    database.createObjectStore("days", { keyPath: "date" });
    database.createObjectStore("settings");
  }
  if (from < 2) database.createObjectStore("weeks", { keyPath: "start" });
  // Days can have more in them from 3 on. What was saved before is right as it is, but an
  // older version would lose the rest, so this keeps those out.
  // Before 6, there were no day types, before 7 no scale had been renamed, and before 8
  // nobody could choose what's on the main screen, so there's nothing to add for those.
  // Before 4, measurements were only shown in cm. Before 5, there were no macros or goals,
  // before 7 there were no sizes, and before 10 they couldn't say how their food labels
  // count carbs. This only adds the ones that aren't there.
  if (from < 10) {
    const store = saved.objectStore("settings");
    const old: IDBRequest<Partial<Settings> | undefined> = store.get(SETTINGS);
    old.onsuccess = () => {
      if (!old.result) return;
      const macros = { ...UNTOUCHED.macros, ...old.result.macros };
      store.put({ length_unit: "cm", ...UNTOUCHED, ...old.result, macros }, SETTINGS);
    };
  }
  // Before 9, it never asked whether they'd had a break, so nobody had said no.
  if (from < 9) {
    const store = saved.objectStore("settings");
    const old: IDBRequest<Partial<Calendar> | undefined> = store.get(CALENDAR);
    old.onsuccess = () => {
      if (old.result) store.put({ ...NO_CALENDAR, ...old.result }, CALENDAR);
    };
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (request.transaction) upgrade(request.result, request.transaction, oldVersion);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

interface Stores {
  days: IDBObjectStore;
  settings: IDBObjectStore;
  weeks: IDBObjectStore;
  /** Works on what's asked for once it's here. If that throws, nothing's saved. */
  once: <Result>(request: IDBRequest<Result>, work: (result: Result) => void) => void;
}

/**
 * Runs work in one transaction, so it's all saved or none of it is. Nothing stays open
 * afterwards, so an old tab can't hold up a newer version's upgrade.
 */
async function transact<Result>(
  mode: IDBTransactionMode,
  work: (stores: Stores) => () => Result,
): Promise<Result> {
  const release = mode === "readwrite" ? hold() : () => {};
  try {
    const database = await open();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(["days", "settings", "weeks"], mode);
        // If `once` has said why already, this does nothing.
        transaction.onabort = () => reject(transaction.error);
        try {
          const result = work({
            days: transaction.objectStore("days"),
            settings: transaction.objectStore("settings"),
            weeks: transaction.objectStore("weeks"),
            once(request, work) {
              request.onsuccess = () => {
                try {
                  work(request.result);
                } catch (error) {
                  reject(error);
                  transaction.abort();
                }
              };
            },
          });
          transaction.oncomplete = () => resolve(result());
        } catch (error) {
          // Otherwise, what it did before this would still be saved.
          reject(error);
          transaction.abort();
        }
      });
    } finally {
      database.close();
    }
  } finally {
    release();
  }
}

export interface Saved extends Omit<Records, "settings"> {
  settings: Settings | null;
  /** The day the last backup was made, if there's been one. */
  last_backup: Day | null;
  suggest_install: boolean;
  /** Whether single keys do anything in the desktop layout. */
  shortcuts: boolean;
}

const daysFrom = (saved: SavedDay[]): Days =>
  new Map(saved.map(({ date, ...logged }) => [date, logged]));

export const readAll = (): Promise<Saved> =>
  transact("readonly", (stores) => {
    const settings: IDBRequest<Settings | undefined> = stores.settings.get(SETTINGS);
    const days: IDBRequest<SavedDay[]> = stores.days.getAll();
    const weeks: IDBRequest<Week[]> = stores.weeks.getAll();
    const calendar: IDBRequest<Calendar | undefined> = stores.settings.get(CALENDAR);
    const renamed: IDBRequest<Rename[] | undefined> = stores.settings.get(RENAMED);
    const home: IDBRequest<Chosen | undefined> = stores.settings.get(HOME);
    const last: IDBRequest<Day | undefined> = stores.settings.get(LAST_BACKUP);
    const hidden: IDBRequest<true | undefined> = stores.settings.get(NO_INSTALL);
    const off: IDBRequest<true | undefined> = stores.settings.get(NO_SHORTCUTS);
    return () => ({
      settings: settings.result ?? null,
      days: daysFrom(days.result),
      weeks: weeks.result,
      calendar: calendar.result ?? NO_CALENDAR,
      renamed_scales: renamed.result ?? [],
      home: home.result ?? USUAL_HOME,
      last_backup: last.result ?? null,
      suggest_install: !hidden.result,
      shortcuts: !off.result,
    });
  });

/** Everything they'd want kept, to notice if another tab changes it. */
export const asText = ({
  settings,
  days,
  weeks,
  calendar,
  renamed_scales,
  home,
}: Saved) =>
  JSON.stringify([settings, [...days], weeks, calendar, renamed_scales, home]);

/** Changes only what's given, and removes any day that has nothing left. */
function change(days: IDBObjectStore, changes: Changes) {
  for (const [date, change] of changes) {
    const request: IDBRequest<SavedDay | undefined> = days.get(date);
    request.onsuccess = () => {
      const day = withChange(request.result, change);
      if (isEmpty(day)) days.delete(date);
      else days.put({ ...day, date });
    };
  }
}

/**
 * `change` is given what's saved now, so two tabs can't undo what the other did. If it
 * throws, nothing's saved.
 */
function update<Value>(
  { settings, once }: Stores,
  key: string,
  usual: Value,
  change: (value: Value) => Value,
) {
  const old: IDBRequest<Value | undefined> = settings.get(key);
  once(old, (old = usual) => settings.put(change(old), key));
}

/**
 * `renamed` is what this tab last read, as another can have renamed a scale since. If
 * there's a change to the calendar too, both are saved or neither is.
 */
export const saveDays = (
  changes: Changes,
  renamed: readonly Rename[],
  changeCalendar?: (calendar: Calendar) => Calendar,
): Promise<void> =>
  transact("readwrite", (stores) => {
    const now: IDBRequest<Rename[] | undefined> = stores.settings.get(RENAMED);
    stores.once(now, (now = []) => {
      change(stores.days, withNewNames(changes, renamesSince(renamed, now)));
    });
    if (changeCalendar) {
      update(stores, CALENDAR, NO_CALENDAR, changeCalendar);
    }
    return () => undefined;
  });

/**
 * Gives a scale's readings a new name. If another tab has renamed any scale since this one
 * read `renamed`, or used the new name, nothing's saved.
 */
export const renameScale = (
  rename: Rename,
  renamed: readonly Rename[],
): Promise<void> =>
  transact("readwrite", (stores) => {
    const old: IDBRequest<Rename[] | undefined> = stores.settings.get(RENAMED);
    const saved: IDBRequest<SavedDay[]> = stores.days.getAll();
    // This is asked for last, so the other's here by now.
    stores.once(saved, (saved) => {
      const days = daysFrom(saved);
      const now = old.result ?? [];
      const scales = scalesIn(days, now);
      if (
        areRenamed(renamed, now) ||
        !scales.includes(rename.from) ||
        refuseName(scales, rename)
      ) {
        throw new Refused(
          "Another tab has changed your scales, so nothing was saved. Check the name, then save again.",
        );
      }
      change(stores.days, renameChanges(days, rename));
      stores.settings.put([...now, rename], RENAMED);
    });
    return () => undefined;
  });

export const removeDay = (day: Day): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.days.delete(day);
    return () => undefined;
  });

export const saveSettings = (settings: Settings, changes?: Changes): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.settings.put(settings, SETTINGS);
    if (changes) change(stores.days, changes);
    return () => undefined;
  });

const saveChange =
  <Value>(key: string, usual: Value) =>
  (change: (value: Value) => Value): Promise<void> =>
    transact("readwrite", (stores) => {
      update(stores, key, usual, change);
      return () => undefined;
    });
export const saveCalendar = saveChange<Calendar>(CALENDAR, NO_CALENDAR);
export const saveHome = saveChange<Chosen>(HOME, USUAL_HOME);

export const saveWeek = (week: Week, today: Day): Promise<void> =>
  transact("readwrite", (stores) => {
    const saved: IDBRequest<Week[]> = stores.weeks.getAll();
    saved.onsuccess = () => {
      for (const old of saved.result) {
        if (isReplacedBy(old, week, today)) stores.weeks.delete(old.start);
      }
      stores.weeks.put(week);
    };
    return () => undefined;
  });

export const saveLastBackup = (day: Day): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.settings.put(day, LAST_BACKUP);
    return () => undefined;
  });

export const stopSuggestingInstall = (): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.settings.put(true, NO_INSTALL);
    return () => undefined;
  });

export const saveShortcuts = (on: boolean): Promise<void> =>
  transact("readwrite", (stores) => {
    if (on) stores.settings.delete(NO_SHORTCUTS);
    else stores.settings.put(true, NO_SHORTCUTS);
    return () => undefined;
  });

/**
 * Swaps everything for what's in a backup, or changes nothing if any of it fails. It keeps
 * what they've said wasn't a break since, so that it doesn't ask again.
 */
export const replaceAll = (records: Records, made: Day): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.days.clear();
    stores.weeks.clear();
    stores.settings.put(records.settings, SETTINGS);
    const old: IDBRequest<Calendar | undefined> = stores.settings.get(CALENDAR);
    stores.once(old, (old = NO_CALENDAR) => {
      stores.settings.put(withoutAsking(records.calendar, old.not_breaks), CALENDAR);
    });
    stores.settings.put(records.renamed_scales, RENAMED);
    stores.settings.put(records.home, HOME);
    stores.settings.put(made, LAST_BACKUP);
    for (const [date, logged] of records.days) stores.days.put({ ...logged, date });
    for (const week of records.weeks) stores.weeks.put(week);
    return () => undefined;
  });

/**
 * Asks the browser not to delete everything when it needs space. Firefox shows a pop-up
 * for this, so it isn't asked.
 */
export async function askToKeep() {
  if (navigator.userAgent.includes("Firefox/")) return;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // It's only a request, so nothing depends on it.
  }
}

/** The page that was here before the app saved when it was first opened. */
export function deletePlaceholder() {
  try {
    indexedDB.deleteDatabase("trendline-placeholder");
  } catch {
    // Firefox throws if it's set to block cookies. There's nothing to delete then.
  }
}
