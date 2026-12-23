// Only for this placeholder, so the app itself can start with a clean database.
const DATABASE = "trendline-placeholder";
const STORE = "opened";
const KEY = "first";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** When this browser first opened the page. Saves the time if it hasn't before. */
export async function firstOpened(): Promise<Date> {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      const saved: IDBRequest<Date | undefined> = store.get(KEY);
      let first: Date;
      saved.onsuccess = () => {
        first = saved.result ?? new Date();
        if (!saved.result) store.put(first, KEY);
      };
      transaction.oncomplete = () => resolve(first);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}
