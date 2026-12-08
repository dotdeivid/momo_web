/**
 * Persists File System Access API handles (FileSystemDirectoryHandle / FileSystemFileHandle)
 * and fallback file/workspace snapshots in IndexedDB so the browser can restore the user's
 * local workspace across page reloads (including on Android/mobile browsers without FS Access API).
 * Handles and snapshots stay strictly in the user's browser; no file contents leave the device.
 */

const DB_NAME = 'momo_web_handles';
const STORE_NAME = 'handles';
const WORKSPACE_KEY = 'workspace_dir';
const EXTERNAL_FILE_KEY = 'external_file';
const WORKSPACE_SNAPSHOT_KEY = 'workspace_snapshot';
const EXTERNAL_SNAPSHOT_KEY = 'external_snapshot';
const RECENTS_KEY = 'recents';
const MAX_RECENTS = 6;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function putHandle(key, value) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore in private mode or browsers without structured-clone handle support.
  }
}

async function getHandle(key) {
  try {
    const db = await openDb();
    const result = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

async function deleteHandle(key) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore.
  }
}

export function saveWorkspaceHandle(handle) {
  return handle ? putHandle(WORKSPACE_KEY, handle) : clearWorkspaceHandle();
}

export function loadWorkspaceHandle() {
  return getHandle(WORKSPACE_KEY);
}

export function clearWorkspaceHandle() {
  return deleteHandle(WORKSPACE_KEY);
}

export function saveExternalFileHandle(handle) {
  return handle ? putHandle(EXTERNAL_FILE_KEY, handle) : clearExternalFileHandle();
}

export function loadExternalFileHandle() {
  return getHandle(EXTERNAL_FILE_KEY);
}

export function clearExternalFileHandle() {
  return deleteHandle(EXTERNAL_FILE_KEY);
}

export function saveWorkspaceSnapshot(snapshot) {
  return snapshot ? putHandle(WORKSPACE_SNAPSHOT_KEY, snapshot) : clearWorkspaceSnapshot();
}

export function loadWorkspaceSnapshot() {
  return getHandle(WORKSPACE_SNAPSHOT_KEY);
}

export function clearWorkspaceSnapshot() {
  return deleteHandle(WORKSPACE_SNAPSHOT_KEY);
}

export function saveExternalFileSnapshot(snapshot) {
  return snapshot ? putHandle(EXTERNAL_SNAPSHOT_KEY, snapshot) : clearExternalFileSnapshot();
}

export function loadExternalFileSnapshot() {
  return getHandle(EXTERNAL_SNAPSHOT_KEY);
}

export function clearExternalFileSnapshot() {
  return deleteHandle(EXTERNAL_SNAPSHOT_KEY);
}

const RECENT_SNAPSHOT_PREFIX = 'recent_snapshot:';

export async function loadRecents() {
  const list = await getHandle(RECENTS_KEY);
  return Array.isArray(list) ? list : [];
}

export function loadRecentSnapshot(id) {
  return id ? getHandle(`${RECENT_SNAPSHOT_PREFIX}${id}`) : Promise.resolve(null);
}

export async function addRecentEntry({ kind, name, handle = null, snapshot = null }) {
  if (!name || (kind !== 'folder' && kind !== 'file')) return loadRecents();
  const id = `${kind}:${name}`;
  const current = await loadRecents();
  if (snapshot) {
    await putHandle(`${RECENT_SNAPSHOT_PREFIX}${id}`, snapshot);
  }
  const entry = {
    id,
    kind,
    name,
    openedAt: Date.now(),
    handle,
    hasSnapshot: Boolean(snapshot),
  };
  const deduped = [entry, ...current.filter((item) => item && item.id !== id)];
  const next = deduped.slice(0, MAX_RECENTS);
  const evicted = deduped.slice(MAX_RECENTS);
  for (const old of evicted) {
    if (old && old.id) void deleteHandle(`${RECENT_SNAPSHOT_PREFIX}${old.id}`);
  }
  await putHandle(RECENTS_KEY, next);
  return next;
}

export async function removeRecentEntry(id) {
  const current = await loadRecents();
  const next = current.filter((item) => item && item.id !== id);
  await Promise.all([
    putHandle(RECENTS_KEY, next),
    deleteHandle(`${RECENT_SNAPSHOT_PREFIX}${id}`),
  ]);
  return next;
}
