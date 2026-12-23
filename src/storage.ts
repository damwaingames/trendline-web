/** Everything the app saves, in IndexedDB. */
import type { Day } from "./days";
import {
  type Changes,
  type Days,
  isEmpty,
  type Logged,
  NOTHING,
  type Settings,
} from "./records";

const NAME = "trendline";
const VERSION = 1;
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
      const transaction = database.transaction(["days", "settings"], mode);
      const result = work({
        days: transaction.objectStore("days"),
        settings: transaction.objectStore("settings"),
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
}

export const readAll = (): Promise<Saved> =>
  transact("readonly", (stores) => {
    const settings: IDBRequest<Settings | undefined> = stores.settings.get(SETTINGS);
    const days: IDBRequest<SavedDay[]> = stores.days.getAll();
    return () => ({
      settings: settings.result ?? null,
      days: new Map(days.result.map(({ date, ...logged }) => [date, logged])),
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

/** The page that was here before the app saved when it was first opened. */
export function deletePlaceholder() {
  try {
    indexedDB.deleteDatabase("trendline-placeholder");
  } catch {
    // Firefox throws if it's set to block cookies. There's nothing to delete then.
  }
}
