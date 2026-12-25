// kit-pictures.js — the pictures of the seminar kit, kept in this browser (IndexedDB) under the
// item's key: { png (Blob), title, subtitle, warning }. A browser that refuses storage keeps
// them for this visit only.

const DB = 'hepAtlasKit';
const STORE = 'pictures';
const memory = new Map();

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function putPicture(key, value) {
  memory.set(key, value);
  try { await run('readwrite', (store) => store.put(value, key)); } catch (error) { window.console.warn(error); }
}

export async function dropPicture(key) {
  memory.delete(key);
  try { await run('readwrite', (store) => store.delete(key)); } catch (error) { window.console.warn(error); }
}

export async function getPicture(key) {
  if (memory.has(key)) return memory.get(key);
  try { return (await run('readonly', (store) => store.get(key))) || null; } catch (error) { return null; }
}
