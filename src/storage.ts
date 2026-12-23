/** Everything the app saves, in IndexedDB. */
import { addDays, type Day } from "./days";
import {
  type Changes,
  type Days,
  isEmpty,
  type Logged,
  NOTHING,
  type Settings,
  type Week,
} from "./records";

const NAME = "trendline";
const VERSION = 2;
const SETTINGS = "settings";

type SavedDay = Logged & { date: Day };

/**
 * Brings a database from any older version up to this one. To change it, add 1 to
 * VERSION and another step here. Never edit a step that's been live, as it won't run
 * again for anyone who's had it.
 */
function upgrade(database: IDBDatabase, from: number) {
  if (from < 1) {
    database.createObjectStore("days", { keyPath: "date" });
    database.createObjectStore("settings");
  }
  if (from < 2) database.createObjectStore("weeks", { keyPath: "start" });
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = (event) => upgrade(request.result, event.oldVersion);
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
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(["days", "settings", "weeks"], mode);
      const result = work({
        days: transaction.objectStore("days"),
        settings: transaction.objectStore("settings"),
        weeks: transaction.objectStore("weeks"),
      });
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export interface Saved {
  settings: Settings | null;
  days: Days;
  /** Each week they've accepted a target for, oldest first. */
  weeks: readonly Week[];
}

export const readAll = (): Promise<Saved> =>
  transact("readonly", (stores) => {
    const settings: IDBRequest<Settings | undefined> = stores.settings.get(SETTINGS);
    const days: IDBRequest<SavedDay[]> = stores.days.getAll();
    const weeks: IDBRequest<Week[]> = stores.weeks.getAll();
    return () => ({
      settings: settings.result ?? null,
      days: new Map(days.result.map(({ date, ...logged }) => [date, logged])),
      weeks: weeks.result,
    });
  });

/** Changes only what's given, and removes any day that has nothing left. */
function change(days: IDBObjectStore, changes: Changes) {
  for (const [date, change] of changes) {
    const request: IDBRequest<SavedDay | undefined> = days.get(date);
    request.onsuccess = () => {
      const day = { ...NOTHING, ...request.result, ...change, date };
      if (isEmpty(day)) days.delete(date);
      else days.put(day);
    };
  }
}

export const saveDays = (changes: Changes): Promise<void> =>
  transact("readwrite", (stores) => {
    change(stores.days, changes);
    return () => undefined;
  });

export const saveSettings = (settings: Settings, changes?: Changes): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.settings.put(settings, SETTINGS);
    if (changes) change(stores.days, changes);
    return () => undefined;
  });

/** Any that start during it go, so that it lasts all seven days. */
export const saveWeek = (week: Week): Promise<void> =>
  transact("readwrite", (stores) => {
    stores.weeks.delete(IDBKeyRange.bound(week.start, addDays(week.start, 6)));
    stores.weeks.put(week);
    return () => undefined;
  });

/** The page that was here before the app saved when it was first opened. */
export function deletePlaceholder() {
  try {
    indexedDB.deleteDatabase("trendline-placeholder");
  } catch {
    // Firefox throws if it's set to block cookies. There's nothing to delete then.
  }
}
