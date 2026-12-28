/** Everything the app saves, in IndexedDB. */
import { hold } from "./busy";
import { addDays, type Day } from "./days";
import {
  type Calendar,
  type Changes,
  isEmpty,
  isPossible,
  type Logged,
  NO_CALENDAR,
  type Records,
  type Settings,
  UNTOUCHED,
  type Week,
  withChange,
} from "./records";

const NAME = "trendline";
const VERSION = 6;
// These are all kept in the settings store. The last two are about this browser, so they
// aren't in backups.
const SETTINGS = "settings";
const CALENDAR = "calendar";
const LAST_BACKUP = "last backup";
const NO_INSTALL = "don't suggest installing";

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
  // Before 6, there were no day types, so there's nothing to add for those.
  // Before 4, measurements were only shown in cm. Before 5, there were no macros or goals.
  if (from < 5) {
    const store = saved.objectStore("settings");
    const old: IDBRequest<Partial<Settings> | undefined> = store.get(SETTINGS);
    old.onsuccess = () => {
      if (!old.result) return;
      store.put({ length_unit: "cm", ...UNTOUCHED, ...old.result }, SETTINGS);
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
        transaction.onabort = () => reject(transaction.error);
        try {
          const result = work({
            days: transaction.objectStore("days"),
            settings: transaction.objectStore("settings"),
            weeks: transaction.objectStore("weeks"),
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
}

export const readAll = (): Promise<Saved> =>
  transact("readonly", (stores) => {
    const settings: IDBRequest<Settings | undefined> = stores.settings.get(SETTINGS);
    const days: IDBRequest<SavedDay[]> = stores.days.getAll();
    const weeks: IDBRequest<Week[]> = stores.weeks.getAll();
    const calendar: IDBRequest<Calendar | undefined> = stores.settings.get(CALENDAR);
    const last: IDBRequest<Day | undefined> = stores.settings.get(LAST_BACKUP);
    const hidden: IDBRequest<true | undefined> = stores.settings.get(NO_INSTALL);
    return () => ({
      settings: settings.result ?? null,
      days: new Map(days.result.map(({ date, ...logged }) => [date, logged])),
      weeks: weeks.result,
      calendar: calendar.result ?? NO_CALENDAR,
      last_backup: last.result ?? null,
      suggest_install: !hidden.result,
    });
  });

/** Everything they'd want kept, to notice if another tab changes it. */
export const asText = ({ settings, days, weeks, calendar }: Saved) =>
  JSON.stringify([settings, [...days], weeks, calendar]);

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

export const saveDays = (changes: Changes): Promise<void> =>
  transact("readwrite", (stores) => {
    change(stores.days, changes);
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

/**
 * `change` is given what's saved now, so two tabs can't undo what the other did. If it
 * throws, nothing's saved.
 */
export const saveCalendar = (change: (calendar: Calendar) => Calendar): Promise<void> =>
  transact("readwrite", (stores) => {
    const old: IDBRequest<Calendar | undefined> = stores.settings.get(CALENDAR);
    old.onsuccess = () => {
      try {
        stores.settings.put(change(old.result ?? NO_CALENDAR), CALENDAR);
      } catch {
        stores.settings.transaction.abort();
      }
    };
    return () => undefined;
  });

/**
 * Any that start during it go, so that it lasts all seven days. So do any that can't have
 * been given yet, or they'd count again once their date comes.
 */
export const saveWeek = (week: Week): Promise<void> =>
  transact("readwrite", (stores) => {
    const last = addDays(week.start, 6);
    const saved: IDBRequest<Week[]> = stores.weeks.getAll();
    saved.onsuccess = () => {
      for (const old of saved.result) {
        const isDuring = week.start <= old.start && old.start <= last;
        if (isDuring || !isPossible(old, week.since)) stores.weeks.delete(old.start);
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

/** Swaps everything for what's in a backup, or changes nothing if any of it fails. */
export const replaceAll = (records: Records, made: Day): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.days.clear();
    stores.weeks.clear();
    stores.settings.put(records.settings, SETTINGS);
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
