// Persist the loaded workspace image in IndexedDB so a page reload or
// direct navigation to a module does not lose it. Session-scoped by
// intent: cleared when the user clears the image.

const DB_NAME = 'dies-studio';
const STORE = 'workspace';
const KEY = 'source-image';

interface StoredImage {
  name: string;
  type: string;
  blob: Blob;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveWorkspaceImage(file: File): Promise<void> {
  const record: StoredImage = {
    name: file.name,
    type: file.type,
    blob: file,
    savedAt: Date.now(),
  };
  await withStore('readwrite', (store) => store.put(record, KEY));
}

export async function loadWorkspaceImage(): Promise<File | null> {
  const record = await withStore<StoredImage | undefined>('readonly', (store) => store.get(KEY));
  if (!record?.blob) return null;
  return new File([record.blob], record.name, { type: record.type || record.blob.type });
}

export async function clearWorkspaceImage(): Promise<void> {
  await withStore('readwrite', (store) => store.delete(KEY));
}
