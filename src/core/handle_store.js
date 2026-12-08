/**
 * Persists File System Access API handles (FileSystemDirectoryHandle / FileSystemFileHandle)
 * and fallback file/workspace snapshots in IndexedDB (with a localStorage fallback for
 * lightweight snapshots and recents metadata) so the browser can restore the user's local
 * workspace across page reloads on desktop and Android/mobile browsers.
 * Handles and snapshots stay strictly in the user's browser; no file contents leave the device.
 */

const DB_NAME = 'momo_web_handles';
const STORE_NAME = 'handles';
const WORKSPACE_KEY = 'workspace_dir';
const EXTERNAL_FILE_KEY = 'external_file';
const WORKSPACE_SNAPSHOT_KEY = 'workspace_snapshot';
const EXTERNAL_SNAPSHOT_KEY = 'external_snapshot';
const RECENTS_KEY = 'recents';
const RECENT_SNAPSHOT_PREFIX = 'recent_snapshot:';
const MAX_RECENTS = 5;

const LS_PREFIX = 'momo_web_fb_';
const MAX_LS_SNAPSHOT_BYTES = 2 * 1024 * 1024;

let cachedDbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error || new Error('IndexedDB open failed'));
    };
  });
  return cachedDbPromise;
}

async function putHandle(key, value) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    return true;
  } catch (err) {
    if (typeof indexedDB !== 'undefined' && typeof console !== 'undefined') {
      console.warn('[momo] IndexedDB write failed:', key, err);
    }
    return false;
  }
}

async function getHandle(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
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
  } catch {
    // Ignore.
  }
}

// ---- localStorage fallback helpers (for browsers/Android contexts where IDB fails) ------------

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function lsGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(LS_PREFIX + key) : null;
  } catch {
    return null;
  }
}

function lsSet(key, val) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_PREFIX + key, val);
  } catch {
    // Quota or private mode.
  }
}

function lsDel(key) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_PREFIX + key);
  } catch {
    // Ignore.
  }
}

function serializeSnapshotForLs(snapshot) {
  if (!snapshot) return null;
  if (Array.isArray(snapshot.items)) {
    let total = 0;
    const items = [];
    for (const item of snapshot.items) {
      if (!item || !(item.bytes instanceof Uint8Array)) continue;
      total += item.bytes.byteLength;
      if (total > MAX_LS_SNAPSHOT_BYTES) return null;
      items.push({
        id: item.id,
        name: item.name,
        folder: item.folder,
        ext: item.ext,
        type: item.type,
        lastModified: item.lastModified,
        b64: bytesToBase64(item.bytes),
      });
    }
    return JSON.stringify({ name: snapshot.name, items });
  }
  if (snapshot.bytes instanceof Uint8Array) {
    if (snapshot.bytes.byteLength > MAX_LS_SNAPSHOT_BYTES) return null;
    return JSON.stringify({
      name: snapshot.name,
      type: snapshot.type,
      lastModified: snapshot.lastModified,
      b64: bytesToBase64(snapshot.bytes),
    });
  }
  return null;
}

function deserializeSnapshotFromLs(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (Array.isArray(parsed.items)) {
      return {
        name: parsed.name,
        items: parsed.items.map((item) => ({
          id: item.id,
          name: item.name,
          folder: item.folder,
          ext: item.ext,
          type: item.type,
          lastModified: item.lastModified,
          bytes: base64ToBytes(item.b64),
        })),
      };
    }
    if (typeof parsed.b64 === 'string') {
      return {
        name: parsed.name,
        type: parsed.type,
        lastModified: parsed.lastModified,
        bytes: base64ToBytes(parsed.b64),
      };
    }
    return null;
  } catch {
    return null;
  }
}

// ---- Snapshot references --------------------------------------------------------------------
// A snapshot is stored once, under its recent entry; the workspace and the open single file
// only keep a small `{ ref }` to it. Older saves stored the full snapshot under their own key,
// which is still read.

export function recentId(kind, name) {
  return `${kind}:${name}`;
}

async function writeRef(key, id) {
  const ref = { ref: id };
  lsSet(key, JSON.stringify(ref));
  await putHandle(key, ref);
}

async function loadSnapshotOrRef(key) {
  let value = await getHandle(key);
  if (!value) {
    const raw = lsGet(key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        value = parsed && typeof parsed.ref === 'string' ? parsed : deserializeSnapshotFromLs(raw);
      } catch {
        value = null;
      }
    }
  }
  if (value && typeof value.ref === 'string') return loadRecentSnapshot(value.ref);
  return value || null;
}

/**
 * Stores the full copy of a folder or file for [id]. Returns whether it was written (false
 * when the browser refused it, e.g. out of quota).
 */
export async function saveRecentSnapshot(id, snapshot) {
  const key = `${RECENT_SNAPSHOT_PREFIX}${id}`;
  const serialized = serializeSnapshotForLs(snapshot);
  if (serialized) lsSet(key, serialized);
  else lsDel(key);
  return putHandle(key, snapshot);
}

// ---- Public API -------------------------------------------------------------------------------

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

export async function saveWorkspaceSnapshot(snapshot) {
  if (!snapshot) return clearWorkspaceSnapshot();
  const stored = await saveRecentSnapshot(recentId('folder', snapshot.name), snapshot);
  await saveWorkspaceSnapshotRef(snapshot.name);
  return stored;
}

/** Points the workspace to the copy kept with its recent entry (no data is written). */
export async function saveWorkspaceSnapshotRef(name) {
  await writeRef(WORKSPACE_SNAPSHOT_KEY, recentId('folder', name));
}

export async function loadWorkspaceSnapshot() {
  return loadSnapshotOrRef(WORKSPACE_SNAPSHOT_KEY);
}

export async function clearWorkspaceSnapshot() {
  lsDel(WORKSPACE_SNAPSHOT_KEY);
  await deleteHandle(WORKSPACE_SNAPSHOT_KEY);
}

export async function saveExternalFileSnapshot(snapshot) {
  if (!snapshot) return clearExternalFileSnapshot();
  const stored = await saveRecentSnapshot(recentId('file', snapshot.name), snapshot);
  await saveExternalFileSnapshotRef(snapshot.name);
  return stored;
}

/** Points the open single file to the copy kept with its recent entry. */
export async function saveExternalFileSnapshotRef(name) {
  await writeRef(EXTERNAL_SNAPSHOT_KEY, recentId('file', name));
}

export async function loadExternalFileSnapshot() {
  return loadSnapshotOrRef(EXTERNAL_SNAPSHOT_KEY);
}

export async function clearExternalFileSnapshot() {
  lsDel(EXTERNAL_SNAPSHOT_KEY);
  await deleteHandle(EXTERNAL_SNAPSHOT_KEY);
}

export async function loadRecents() {
  const list = await getHandle(RECENTS_KEY);
  if (Array.isArray(list) && list.length > 0) return list;
  const raw = lsGet(RECENTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadRecentSnapshot(id) {
  if (!id) return null;
  const key = `${RECENT_SNAPSHOT_PREFIX}${id}`;
  const fromIdb = await getHandle(key);
  if (fromIdb) return fromIdb;
  return deserializeSnapshotFromLs(lsGet(key));
}

/**
 * Moves [name] to the top of the recents. The small list is written first, so it survives
 * even if a large [snapshot] that follows is cut short (a reload while saving). Pass
 * [hasSnapshot] when the copy is (or will be) stored separately with [saveRecentSnapshot].
 */
export async function addRecentEntry({
  kind,
  name,
  handle = null,
  snapshot = null,
  hasSnapshot = false,
}) {
  if (!name || (kind !== 'folder' && kind !== 'file')) return loadRecents();
  const id = recentId(kind, name);
  const current = await loadRecents();
  const entry = {
    id,
    kind,
    name,
    openedAt: Date.now(),
    handle,
    hasSnapshot: Boolean(snapshot) || hasSnapshot,
  };
  const deduped = [entry, ...current.filter((item) => item && item.id !== id)];
  const next = deduped.slice(0, MAX_RECENTS);
  const evicted = deduped.slice(MAX_RECENTS);
  for (const old of evicted) {
    if (old && old.id) {
      const oldKey = `${RECENT_SNAPSHOT_PREFIX}${old.id}`;
      lsDel(oldKey);
      void deleteHandle(oldKey);
    }
  }
  const lsRecents = next.map(({ id: rid, kind: rkind, name: rname, openedAt, hasSnapshot: has }) => ({
    id: rid,
    kind: rkind,
    name: rname,
    openedAt,
    handle: null,
    hasSnapshot: has,
  }));
  lsSet(RECENTS_KEY, JSON.stringify(lsRecents));
  await putHandle(RECENTS_KEY, next);
  if (snapshot) await saveRecentSnapshot(id, snapshot);
  return next;
}

export async function removeRecentEntry(id) {
  const current = await loadRecents();
  const next = current.filter((item) => item && item.id !== id);
  const snapKey = `${RECENT_SNAPSHOT_PREFIX}${id}`;
  lsDel(snapKey);
  const lsRecents = next.map(({ id: rid, kind: rkind, name: rname, openedAt, hasSnapshot }) => ({
    id: rid,
    kind: rkind,
    name: rname,
    openedAt,
    handle: null,
    hasSnapshot,
  }));
  lsSet(RECENTS_KEY, JSON.stringify(lsRecents));
  await Promise.all([putHandle(RECENTS_KEY, next), deleteHandle(snapKey)]);
  return next;
}
