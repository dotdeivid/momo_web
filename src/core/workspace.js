/**
 * Ephemeral browser-only workspace manager & pure path helpers.
 * Reads local folders/files in memory via File System Access API or <input>/Drag&Drop,
 * never uploading anything to any server.
 */

import { linksToTarget } from './backlinks.js';

const MAX_TEXT_BYTES = 10 * 1024 * 1024; // 10 MB, matching Android guard.
const MARKDOWN_EXTS = new Set(['md', 'markdown', 'txt']);
const IMAGE_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  jfif: 'image/jpeg',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

export function extensionOf(name) {
  const dot = String(name || '').lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function isMarkdownFile(name) {
  return MARKDOWN_EXTS.has(extensionOf(name));
}

export function isImageFile(name) {
  return Object.prototype.hasOwnProperty.call(IMAGE_MIME, extensionOf(name));
}

export function isHiddenSegment(name) {
  return !name || name.startsWith('.') || name === 'node_modules';
}

export function normalizePath(path) {
  const raw = String(path || '').replace(/\\/g, '/');
  const out = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length > 0) out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

export function dirname(path) {
  const norm = normalizePath(path);
  const slash = norm.lastIndexOf('/');
  return slash === -1 ? '' : norm.slice(0, slash);
}

export function basename(path) {
  const norm = normalizePath(path);
  const slash = norm.lastIndexOf('/');
  return slash === -1 ? norm : norm.slice(slash + 1);
}

export function resolveRelativePath(baseFilePath, relativePath) {
  let clean = String(relativePath || '').split('#')[0].split('?')[0].trim();
  if (!clean) return '';
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep raw if malformed percent encoding.
  }
  if (clean.startsWith('/')) return normalizePath(clean.slice(1));
  const baseDir = baseFilePath ? dirname(baseFilePath) : '';
  return normalizePath(baseDir ? `${baseDir}/${clean}` : clean);
}

/**
 * Candidate workspace paths for a relative reference: first relative to the document's
 * directory, then falling back to the workspace root when the document lives in a subfolder
 * or is an external single file.
 */
export function candidateRelativePaths(baseFilePath, relativePath) {
  const primary = resolveRelativePath(baseFilePath, relativePath);
  if (!primary) return [];
  const out = [primary];
  if (baseFilePath && dirname(baseFilePath)) {
    const fromRoot = resolveRelativePath('', relativePath);
    if (fromRoot && fromRoot !== primary) out.push(fromRoot);
  }
  return out;
}

export function uniqueTargetPath(existingIds, targetPath) {
  const norm = normalizePath(targetPath);
  if (!norm || !existingIds.has(norm)) return norm;
  const dir = dirname(norm);
  const name = basename(norm);
  const dot = name.lastIndexOf('.');
  const stem = dot <= 0 ? name : name.slice(0, dot);
  const ext = dot <= 0 ? '' : name.slice(dot);
  for (let i = 1; i < 10000; i++) {
    const candidateName = `${stem} (${i})${ext}`;
    const candidate = dir ? `${dir}/${candidateName}` : candidateName;
    if (!existingIds.has(candidate)) return candidate;
  }
  return norm;
}

export function filterWorkspaceEntries(entries, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (e) => e.name.toLowerCase().includes(q) || e.folder.toLowerCase().includes(q),
  );
}

export function buildSnippet(text, index, queryLength) {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + queryLength + 50);
  let snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (start > 0) snippet = `…${snippet}`;
  if (end < text.length) snippet = `${snippet}…`;
  return snippet;
}

function decodeTextBytes(buffer) {
  if (buffer.byteLength > MAX_TEXT_BYTES) {
    throw new Error('File is larger than 10 MB.');
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return { text: decoder.decode(buffer), utf8Valid: true };
  } catch {
    const fallback = new TextDecoder('windows-1252', { fatal: false });
    return { text: fallback.decode(buffer), utf8Valid: false };
  }
}

function pickViaInput({ accept = '', multiple = false, directory = false } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.multiple = multiple || directory;
    if (directory) input.webkitdirectory = true;
    input.style.display = 'none';
    let settled = false;
    const finish = (files) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish(Array.from(input.files || [])));
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

async function readHandleTree(dirHandle, prefix, collect) {
  for await (const [name, handle] of dirHandle.entries()) {
    if (isHiddenSegment(name)) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      await readHandleTree(handle, rel, collect);
    } else {
      collect.push({ path: rel, name, handle, file: null });
    }
  }
}

async function readDroppedDirectory(dirEntry, prefix, collect) {
  const reader = dirEntry.createReader();
  const readBatch = () =>
    new Promise((resolve, reject) => reader.readEntries(resolve, reject));
  while (true) {
    const entries = await readBatch();
    if (!entries.length) break;
    for (const entry of entries) {
      if (isHiddenSegment(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory) {
        await readDroppedDirectory(entry, rel, collect);
      } else if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        collect.push({ path: rel, name: entry.name, handle: null, file });
      }
    }
  }
}

async function getDirectoryHandleForPath(rootHandle, relDir, create = false) {
  let current = rootHandle;
  const parts = normalizePath(relDir).split('/').filter(Boolean);
  for (const part of parts) {
    current = await current.getDirectoryHandle(part, { create });
  }
  return current;
}

export function createWorkspace({ extraExtensions = new Set() } = {}) {
  let workspaceName = null;
  let rootHandle = null;
  // id -> { id, name, folder, ext, inWorkspace, handle, file, writable }
  const files = new Map();
  // id -> blob URL (revoked on clear or reset)
  const blobUrls = new Map();
  // id -> { size, lastModified, text, lower }
  const textCache = new Map();
  let syntheticSeq = 0;

  function isListedDoc(name) {
    const ext = extensionOf(name);
    return MARKDOWN_EXTS.has(ext) || extraExtensions.has(ext);
  }

  function revokeBlobUrls() {
    for (const url of blobUrls.values()) {
      URL.revokeObjectURL(url);
    }
    blobUrls.clear();
  }

  function clearWorkspace() {
    revokeBlobUrls();
    files.clear();
    textCache.clear();
    workspaceName = null;
    rootHandle = null;
  }

  function indexItems(rawItems, rootName) {
    clearWorkspace();
    workspaceName = rootName;
    for (const item of rawItems) {
      const path = normalizePath(item.path);
      if (!path) continue;
      const ext = extensionOf(item.name);
      if (!isListedDoc(item.name) && !isImageFile(item.name)) continue;
      files.set(path, {
        id: path,
        name: item.name,
        folder: dirname(path),
        ext,
        inWorkspace: true,
        handle: item.handle || null,
        file: item.file || null,
      });
    }
    for (const key of textCache.keys()) {
      if (!files.has(key)) textCache.delete(key);
    }
  }

  function listEntries() {
    if (!workspaceName) return null;
    const out = [];
    for (const item of files.values()) {
      if (item.inWorkspace && isListedDoc(item.name)) {
        out.push({ id: item.id, name: item.name, folder: item.folder, ext: item.ext });
      }
    }
    out.sort((a, b) => a.id.localeCompare(b.id, undefined, { sensitivity: 'base' }));
    return out;
  }

  async function openFolder() {
    if (typeof window.showDirectoryPicker === 'function') {
      try {
        const dir = await window.showDirectoryPicker({ mode: 'read' });
        const collected = [];
        await readHandleTree(dir, '', collected);
        indexItems(collected, dir.name);
        rootHandle = dir;
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
        // Fall through to webkitdirectory input if picker blocked/unsupported.
      }
    }

    const picked = await pickViaInput({ directory: true });
    if (!picked.length) return false;
    const firstRel = picked[0].webkitRelativePath || picked[0].name;
    const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Folder';
    const collected = [];
    for (const file of picked) {
      const rel = file.webkitRelativePath || file.name;
      const parts = rel.split('/');
      const stripped = parts.length > 1 ? parts.slice(1).join('/') : rel;
      if (stripped.split('/').some(isHiddenSegment)) continue;
      collected.push({ path: stripped, name: file.name, handle: null, file });
    }
    indexItems(collected, rootName);
    return true;
  }

  async function queryOrRequestRead(handle, request) {
    if (!handle || typeof handle.queryPermission !== 'function') return 'denied';
    const current = await handle.queryPermission({ mode: 'read' });
    if (current === 'granted') return 'granted';
    if (!request) return current === 'prompt' ? 'needs-permission' : 'denied';
    const next = await handle.requestPermission({ mode: 'read' });
    return next === 'granted' ? 'granted' : 'denied';
  }

  async function restoreFolderFromHandle(dirHandle, { request = false } = {}) {
    if (!dirHandle) return 'denied';
    try {
      const perm = await queryOrRequestRead(dirHandle, request);
      if (perm !== 'granted') return perm;
      const collected = [];
      await readHandleTree(dirHandle, '', collected);
      indexItems(collected, dirHandle.name);
      rootHandle = dirHandle;
      return 'restored';
    } catch {
      return 'denied';
    }
  }

  async function restoreFileFromHandle(fileHandle, { request = false } = {}) {
    if (!fileHandle) return { status: 'denied' };
    try {
      const perm = await queryOrRequestRead(fileHandle, request);
      if (perm !== 'granted') return { status: perm, name: fileHandle.name };
      const file = await fileHandle.getFile();
      const id = `__external_${++syntheticSeq}/${file.name}`;
      files.set(id, {
        id,
        name: file.name,
        folder: '',
        ext: extensionOf(file.name),
        inWorkspace: false,
        handle: fileHandle,
        file,
      });
      return { status: 'restored', doc: await readDocument(id) };
    } catch {
      return { status: 'denied' };
    }
  }

  async function refreshFromHandle() {
    if (!rootHandle) return;
    const dir = rootHandle;
    const collected = [];
    await readHandleTree(dir, '', collected);
    for (const [k, v] of files.entries()) {
      if (v.inWorkspace) files.delete(k);
    }
    workspaceName = dir.name;
    rootHandle = dir;
    for (const item of collected) {
      const path = normalizePath(item.path);
      if (!path) continue;
      const ext = extensionOf(item.name);
      if (!isListedDoc(item.name) && !isImageFile(item.name)) continue;
      files.set(path, {
        id: path,
        name: item.name,
        folder: dirname(path),
        ext,
        inWorkspace: true,
        handle: item.handle || null,
        file: item.file || null,
      });
    }
    for (const key of textCache.keys()) {
      if (!files.has(key)) textCache.delete(key);
    }
  }

  async function getFileObject(item) {
    if (item.handle) return item.handle.getFile();
    if (item.file) return item.file;
    throw new Error('File no longer accessible');
  }

  async function openSingleFile() {
    let file = null;
    let handle = null;
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const [picked] = await window.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Markdown & text',
              accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] },
            },
          ],
        });
        if (!picked) return null;
        handle = picked;
        file = await picked.getFile();
      } catch (err) {
        if (err && err.name === 'AbortError') return null;
      }
    }
    if (!file) {
      const [picked] = await pickViaInput({ accept: '.md,.markdown,.txt,text/markdown,text/plain' });
      if (!picked) return null;
      file = picked;
    }

    // Check if the file matches an entry already in the open workspace by name when unique.
    const id = `__external_${++syntheticSeq}/${file.name}`;
    files.set(id, {
      id,
      name: file.name,
      folder: '',
      ext: extensionOf(file.name),
      inWorkspace: false,
      handle,
      file,
    });
    return readDocument(id);
  }

  async function importDataTransfer(dataTransfer) {
    const items = Array.from(dataTransfer.items || []);
    const collectedDirs = [];
    const looseFiles = [];

    for (const item of items) {
      if (item.kind !== 'file') continue;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry && entry.isDirectory) {
        const dirItems = [];
        await readDroppedDirectory(entry, '', dirItems);
        collectedDirs.push({ name: entry.name, items: dirItems });
      } else {
        const f = item.getAsFile();
        if (f) looseFiles.push(f);
      }
    }

    if (collectedDirs.length > 0) {
      const first = collectedDirs[0];
      indexItems(first.items, first.name);
      return { kind: 'folder', entries: listEntries() };
    }

    if (!looseFiles.length && dataTransfer.files?.length) {
      looseFiles.push(...Array.from(dataTransfer.files));
    }

    const opened = [];
    for (const file of looseFiles) {
      if (isListedDoc(file.name)) {
        const id = `__external_${++syntheticSeq}/${file.name}`;
        files.set(id, {
          id,
          name: file.name,
          folder: '',
          ext: extensionOf(file.name),
          inWorkspace: false,
          handle: null,
          file,
        });
        opened.push(id);
      } else if (isImageFile(file.name)) {
        const id = normalizePath(file.name);
        files.set(id, {
          id,
          name: file.name,
          folder: '',
          ext: extensionOf(file.name),
          inWorkspace: false,
          handle: null,
          file,
        });
      }
    }
    return { kind: 'files', ids: opened };
  }

  async function readDocument(id) {
    const item = files.get(id);
    if (!item) throw new Error('File not found in workspace');
    const file = await getFileObject(item);
    const buffer = await file.arrayBuffer();
    const { text, utf8Valid } = decodeTextBytes(buffer);
    return {
      id: item.id,
      name: item.name,
      text,
      readOnly: !utf8Valid || !item.handle,
      inWorkspace: item.inWorkspace,
    };
  }

  async function readBytes(id) {
    const item = files.get(id);
    if (!item) throw new Error('File not found in workspace');
    const file = await getFileObject(item);
    return new Uint8Array(await file.arrayBuffer());
  }

  async function ensureWritableHandle(handle) {
    if (!handle || typeof handle.requestPermission !== 'function') return false;
    const current = await handle.queryPermission({ mode: 'readwrite' });
    if (current === 'granted') return true;
    const requested = await handle.requestPermission({ mode: 'readwrite' });
    return requested === 'granted';
  }

  async function writeDocument(id, content) {
    const item = files.get(id);
    if (!item || !item.handle) throw new Error('Read-only document');
    const granted = await ensureWritableHandle(item.handle);
    if (!granted) throw new Error('Write permission denied');
    const writable = await item.handle.createWritable();
    await writable.write(content);
    await writable.close();
    textCache.delete(id);
  }

  async function createInWorkspace(name, content) {
    if (!rootHandle) throw new Error('No writable folder');
    const granted = await ensureWritableHandle(rootHandle);
    if (!granted) throw new Error('Write permission denied');
    const fileHandle = await rootHandle.getFileHandle(name, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    const path = normalizePath(name);
    textCache.delete(path);
    files.set(path, {
      id: path,
      name,
      folder: '',
      ext: extensionOf(name),
      inWorkspace: true,
      handle: fileHandle,
      file: null,
    });
    return { id: path, name };
  }

  async function saveAsFile(suggestedName, content) {
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName,
          types: [
            {
              description: 'Markdown',
              accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        const file = await handle.getFile();
        const id = `__external_${++syntheticSeq}/${file.name}`;
        files.set(id, {
          id,
          name: file.name,
          folder: '',
          ext: extensionOf(file.name),
          inWorkspace: false,
          handle,
          file,
        });
        return { id, name: file.name, downloaded: false };
      } catch (err) {
        if (err && err.name === 'AbortError') return null;
      }
    }

    // Browser download fallback (cannot re-bind handle in place).
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { id: null, name: suggestedName, downloaded: true };
  }

  async function renameDocument(id, newName) {
    const item = files.get(id);
    if (!item || !item.handle || !rootHandle) throw new Error('Cannot rename');
    const granted = await ensureWritableHandle(rootHandle);
    if (!granted) throw new Error('Write permission denied');
    const parentDir = await getDirectoryHandleForPath(rootHandle, item.folder, false);
    const file = await item.handle.getFile();
    const bytes = await file.arrayBuffer();
    const nextHandle = await parentDir.getFileHandle(newName, { create: true });
    const writable = await nextHandle.createWritable();
    await writable.write(bytes);
    await writable.close();
    await parentDir.removeEntry(item.name);
    const nextId = item.folder ? `${item.folder}/${newName}` : newName;
    files.delete(id);
    textCache.delete(id);
    textCache.delete(nextId);
    files.set(nextId, {
      id: nextId,
      name: newName,
      folder: item.folder,
      ext: extensionOf(newName),
      inWorkspace: true,
      handle: nextHandle,
      file: null,
    });
    return { id: nextId, name: newName };
  }

  async function deleteDocument(id) {
    const item = files.get(id);
    if (!item || !item.handle || !rootHandle) throw new Error('Cannot delete');
    const granted = await ensureWritableHandle(rootHandle);
    if (!granted) throw new Error('Write permission denied');
    const parentDir = await getDirectoryHandleForPath(rootHandle, item.folder, false);
    await parentDir.removeEntry(item.name);
    files.delete(id);
    textCache.delete(id);
  }

  async function addToWorkspace({ folderPath = '', asFolder = false } = {}) {
    if (!workspaceName) throw new Error('No open workspace');

    let sourceName = null;
    const collected = [];

    if (asFolder) {
      if (typeof window.showDirectoryPicker === 'function') {
        try {
          const dir = await window.showDirectoryPicker({ mode: 'read' });
          sourceName = dir.name;
          await readHandleTree(dir, '', collected);
        } catch (err) {
          if (err && err.name === 'AbortError') return null;
        }
      }
      if (!sourceName) {
        const picked = await pickViaInput({ directory: true });
        if (!picked.length) return null;
        const firstRel = picked[0].webkitRelativePath || picked[0].name;
        sourceName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Folder';
        for (const file of picked) {
          const rel = file.webkitRelativePath || file.name;
          const parts = rel.split('/');
          const stripped = parts.length > 1 ? parts.slice(1).join('/') : rel;
          if (stripped.split('/').some(isHiddenSegment)) continue;
          collected.push({ path: stripped, name: file.name, handle: null, file });
        }
      }
    } else {
      let pickedFiles = [];
      if (typeof window.showOpenFilePicker === 'function') {
        try {
          const handles = await window.showOpenFilePicker({ multiple: true });
          for (const h of handles) {
            pickedFiles.push(await h.getFile());
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return null;
        }
      }
      if (!pickedFiles.length) {
        pickedFiles = await pickViaInput({ multiple: true });
        if (!pickedFiles.length) return null;
      }
      for (const file of pickedFiles) {
        collected.push({ path: file.name, name: file.name, handle: null, file });
      }
    }

    const valid = collected.filter(
      (item) => isListedDoc(item.name) || isImageFile(item.name),
    );
    const baseDir = normalizePath(folderPath);
    const targetPrefix = asFolder
      ? baseDir
        ? `${baseDir}/${sourceName}`
        : sourceName
      : baseDir;

    const writable = rootHandle ? await ensureWritableHandle(rootHandle) : false;
    let addedCount = 0;
    const addedNames = [];
    const addedIds = [];

    for (const item of valid) {
      const rawTarget = targetPrefix ? `${targetPrefix}/${item.path}` : item.path;
      const targetPath = uniqueTargetPath(files, rawTarget);
      const file = await getFileObject(item);
      let nextHandle = null;

      if (writable) {
        const parentDir = await getDirectoryHandleForPath(rootHandle, dirname(targetPath), true);
        nextHandle = await parentDir.getFileHandle(basename(targetPath), { create: true });
        const stream = await nextHandle.createWritable();
        await stream.write(await file.arrayBuffer());
        await stream.close();
      }

      files.set(targetPath, {
        id: targetPath,
        name: basename(targetPath),
        folder: dirname(targetPath),
        ext: extensionOf(targetPath),
        inWorkspace: true,
        handle: nextHandle,
        file: nextHandle ? null : file,
      });
      addedCount++;
      addedIds.push(targetPath);
      if (!asFolder) addedNames.push(basename(targetPath));
    }

    return {
      files: addedCount,
      names: asFolder ? [sourceName] : addedNames,
      ids: addedIds,
    };
  }

  async function importImage(currentDocId) {
    const [imgFile] = await pickViaInput({ accept: 'image/*' });
    if (!imgFile) return null;

    if (rootHandle && (await ensureWritableHandle(rootHandle))) {
      const assetsDir = await getDirectoryHandleForPath(rootHandle, 'assets', true);
      const uniqueName = `${Date.now()}-${imgFile.name.replace(/\s+/g, '_')}`;
      const handle = await assetsDir.getFileHandle(uniqueName, { create: true });
      const writable = await handle.createWritable();
      await writable.write(await imgFile.arrayBuffer());
      await writable.close();
      const fullPath = `assets/${uniqueName}`;
      files.set(fullPath, {
        id: fullPath,
        name: uniqueName,
        folder: 'assets',
        ext: extensionOf(uniqueName),
        inWorkspace: true,
        handle,
        file: null,
      });
      // Compute relative path from currentDocId's directory.
      const baseDir = currentDocId ? dirname(currentDocId) : '';
      if (!baseDir) return fullPath;
      const depth = baseDir.split('/').filter(Boolean).length;
      return `${'../'.repeat(depth)}${fullPath}`;
    }

    // Fallback when workspace is read-only / no folder open: embed as data URL.
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read image'));
      reader.readAsDataURL(imgFile);
    });
  }

  function lookupFile(targetPath) {
    const exact = files.get(targetPath);
    if (exact) return exact;
    const lower = targetPath.toLowerCase();
    for (const item of files.values()) {
      if (item.id.toLowerCase() === lower) return item;
    }
    return null;
  }

  function lookupRelativeFile(baseDocId, rawPath) {
    for (const candidate of candidateRelativePaths(baseDocId, rawPath)) {
      const item = lookupFile(candidate);
      if (item) return item;
    }
    return null;
  }

  async function resolveImageUrl(baseDocId, rawSrc) {
    const item = lookupRelativeFile(baseDocId, rawSrc);
    if (!item) return null;
    if (blobUrls.has(item.id)) return blobUrls.get(item.id);
    const file = await getFileObject(item);
    const mime = IMAGE_MIME[item.ext] || file.type || '';
    const typedBlob = !file.type && mime ? file.slice(0, file.size, mime) : file;
    const url = URL.createObjectURL(typedBlob);
    blobUrls.set(item.id, url);
    return url;
  }

  function resolveMarkdownLink(baseDocId, rawHref) {
    const item = lookupRelativeFile(baseDocId, rawHref);
    return item && isMarkdownFile(item.name) ? item.id : null;
  }

  function resolveWorkspaceEntry(baseDocId, rawHref) {
    const item = lookupRelativeFile(baseDocId, rawHref);
    if (!item) return null;
    return {
      id: item.id,
      name: item.name,
      folder: item.folder,
      ext: item.ext,
      isMarkdown: isMarkdownFile(item.name),
    };
  }

  async function getCachedText(item) {
    if (item.file && textCache.has(item.id)) {
      const hit = textCache.get(item.id);
      if (hit.size === item.file.size && hit.lastModified === (item.file.lastModified || 0)) {
        return hit;
      }
    }
    const file = await getFileObject(item);
    if (file.size > MAX_TEXT_BYTES) return null;
    const lastModified = file.lastModified || 0;
    const hit = textCache.get(item.id);
    if (hit && hit.size === file.size && hit.lastModified === lastModified) {
      return hit;
    }
    const text = await file.text();
    const entry = { size: file.size, lastModified, text, lower: text.toLowerCase() };
    textCache.set(item.id, entry);
    return entry;
  }

  async function searchContent(query) {
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 3) return [];
    const results = [];
    for (const item of files.values()) {
      if (!item.inWorkspace || !isMarkdownFile(item.name)) continue;
      try {
        const cached = await getCachedText(item);
        if (!cached) continue;
        const idx = cached.lower.indexOf(q);
        if (idx === -1) continue;
        results.push({
          id: item.id,
          name: item.name,
          folder: item.folder,
          snippet: buildSnippet(cached.text, idx, q.length),
        });
        if (results.length >= 50) break;
      } catch {
        // Skip unreadable files.
      }
    }
    return results;
  }

  async function backlinksTo(targetId) {
    if (!workspaceName || !targetId || !isInWorkspace(targetId)) return [];
    const target = files.get(targetId);
    if (!target) return [];
    const lowerName = target.name.toLowerCase();
    const lowerEncoded = encodeURIComponent(target.name).toLowerCase();
    const found = [];

    for (const item of files.values()) {
      if (!item.inWorkspace || item.id === targetId || !isMarkdownFile(item.name)) continue;
      try {
        const cached = await getCachedText(item);
        if (!cached) continue;
        if (!cached.lower.includes(lowerName) && !cached.lower.includes(lowerEncoded)) continue;
        if (
          linksToTarget({
            text: cached.text,
            fromId: item.id,
            targetId,
            targetName: target.name,
            resolveMarkdownLink,
          })
        ) {
          found.push({
            id: item.id,
            name: item.name,
            folder: item.folder,
            ext: item.ext,
          });
        }
      } catch {
        // Skip unreadable files.
      }
    }

    found.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return found;
  }

  function isInWorkspace(id) {
    if (!id) return true;
    const item = files.get(id);
    return Boolean(item && item.inWorkspace);
  }

  function canManageFiles() {
    return Boolean(rootHandle);
  }

  function getRootHandle() {
    return rootHandle;
  }

  function getExternalHandle(id) {
    const item = id ? files.get(id) : null;
    return item && !item.inWorkspace ? item.handle : null;
  }

  const MAX_SNAPSHOT_FILE_BYTES = 25 * 1024 * 1024;
  const MAX_SNAPSHOT_TOTAL_BYTES = 100 * 1024 * 1024;

  async function toStoredBytes(item) {
    const file = await getFileObject(item);
    if (file.size > MAX_SNAPSHOT_FILE_BYTES) return null;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    return {
      name: item.name,
      type: file.type || '',
      lastModified: file.lastModified || 0,
      size: bytes.byteLength,
      bytes,
    };
  }

  function reconstructFile(entry) {
    const type = entry.type || '';
    const lastModified = entry.lastModified || 0;
    const payload = entry.bytes || entry.blob;
    if (typeof File === 'function') {
      return new File([payload], entry.name, { type, lastModified });
    }
    if (typeof Blob === 'function') {
      return payload instanceof Blob ? payload : new Blob([payload], { type });
    }
    return payload;
  }

  const SNAPSHOT_BATCH_SIZE = 8;

  async function exportSnapshot() {
    if (!workspaceName) return null;
    const workspaceItems = [];
    for (const item of files.values()) {
      if (item.inWorkspace) workspaceItems.push(item);
    }
    const items = [];
    let totalBytes = 0;
    for (let i = 0; i < workspaceItems.length; i += SNAPSHOT_BATCH_SIZE) {
      const batch = workspaceItems.slice(i, i + SNAPSHOT_BATCH_SIZE);
      const loaded = await Promise.all(
        batch.map((item) =>
          toStoredBytes(item)
            .then((stored) => (stored ? { item, stored } : null))
            .catch(() => null),
        ),
      );
      let hitLimit = false;
      for (const entry of loaded) {
        if (!entry) continue;
        const { item, stored } = entry;
        if (totalBytes + stored.size > MAX_SNAPSHOT_TOTAL_BYTES) {
          hitLimit = true;
          break;
        }
        totalBytes += stored.size;
        items.push({
          id: item.id,
          name: stored.name,
          folder: item.folder,
          ext: item.ext,
          type: stored.type,
          lastModified: stored.lastModified,
          bytes: stored.bytes,
        });
      }
      if (hitLimit) break;
    }
    return { name: workspaceName, items };
  }

  async function exportSnapshotItems(ids) {
    if (!workspaceName || !Array.isArray(ids) || !ids.length) return [];
    const targetItems = [];
    for (const id of ids) {
      const item = files.get(id);
      if (item && item.inWorkspace) targetItems.push(item);
    }
    const out = [];
    for (let i = 0; i < targetItems.length; i += SNAPSHOT_BATCH_SIZE) {
      const batch = targetItems.slice(i, i + SNAPSHOT_BATCH_SIZE);
      const loaded = await Promise.all(
        batch.map((item) =>
          toStoredBytes(item)
            .then((stored) => (stored ? { item, stored } : null))
            .catch(() => null),
        ),
      );
      for (const entry of loaded) {
        if (!entry) continue;
        const { item, stored } = entry;
        out.push({
          id: item.id,
          name: stored.name,
          folder: item.folder,
          ext: item.ext,
          type: stored.type,
          lastModified: stored.lastModified,
          bytes: stored.bytes,
        });
      }
    }
    return out;
  }

  function restoreFolderFromSnapshot(snapshot) {
    if (!snapshot || !snapshot.name || !Array.isArray(snapshot.items) || !snapshot.items.length) {
      return 'empty';
    }
    clearWorkspace();
    workspaceName = snapshot.name;
    rootHandle = null;
    for (const entry of snapshot.items) {
      if (!entry || !entry.id || !entry.name || (!entry.bytes && !entry.blob)) continue;
      const file = reconstructFile(entry);
      files.set(entry.id, {
        id: entry.id,
        name: entry.name,
        folder: entry.folder || dirname(entry.id),
        ext: entry.ext || extensionOf(entry.name),
        inWorkspace: true,
        handle: null,
        file,
      });
    }
    return files.size > 0 ? 'restored' : 'empty';
  }

  async function exportExternalSnapshot(id) {
    const item = id ? files.get(id) : null;
    if (!item || item.inWorkspace) return null;
    try {
      const stored = await toStoredBytes(item);
      if (!stored) return null;
      return {
        name: stored.name,
        type: stored.type,
        lastModified: stored.lastModified,
        bytes: stored.bytes,
      };
    } catch {
      return null;
    }
  }

  async function restoreFileFromSnapshot(snapshot) {
    if (!snapshot || !snapshot.name || (!snapshot.bytes && !snapshot.blob)) return { status: 'empty' };
    try {
      const file = reconstructFile(snapshot);
      const id = `__external_${++syntheticSeq}/${snapshot.name}`;
      files.set(id, {
        id,
        name: snapshot.name,
        folder: '',
        ext: extensionOf(snapshot.name),
        inWorkspace: false,
        handle: null,
        file,
      });
      return { status: 'restored', doc: await readDocument(id) };
    } catch {
      return { status: 'empty' };
    }
  }

  return {
    get workspaceName() { return workspaceName; },
    get hasWorkspace() { return workspaceName !== null; },
    get hasWritableFolder() { return Boolean(rootHandle); },
    getRootHandle,
    getExternalHandle,
    listEntries,
    openFolder,
    restoreFolderFromHandle,
    exportSnapshot,
    exportSnapshotItems,
    restoreFolderFromSnapshot,
    openSingleFile,
    restoreFileFromHandle,
    exportExternalSnapshot,
    restoreFileFromSnapshot,
    importDataTransfer,
    refreshFromHandle,
    clearWorkspace,
    readDocument,
    readBytes,
    writeDocument,
    createInWorkspace,
    saveAsFile,
    renameDocument,
    deleteDocument,
    addToWorkspace,
    importImage,
    resolveImageUrl,
    resolveMarkdownLink,
    resolveWorkspaceEntry,
    revokeBlobUrls,
    searchContent,
    backlinksTo,
    isInWorkspace,
    canManageFiles,
  };
}
