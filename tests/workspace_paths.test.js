import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addRecentEntry,
  loadExternalFileSnapshot,
  loadRecentSnapshot,
  loadRecents,
  loadWorkspaceSnapshot,
  saveExternalFileSnapshot,
  saveWorkspaceSnapshot,
} from '../src/core/handle_store.js';
import {
  basename,
  buildSnippet,
  candidateRelativePaths,
  createWorkspace,
  dirname,
  extensionOf,
  filterWorkspaceEntries,
  isHiddenSegment,
  isImageFile,
  isMarkdownFile,
  normalizePath,
  resolveRelativePath,
  uniqueTargetPath,
} from '../src/core/workspace.js';

test('path normalization and relative resolution', () => {
  assert.equal(normalizePath('a\\b/./c/../d.md'), 'a/b/d.md');
  assert.equal(dirname('a/b/d.md'), 'a/b');
  assert.equal(dirname('d.md'), '');
  assert.equal(basename('a/b/d.md'), 'd.md');
  assert.equal(extensionOf('Note.MD'), 'md');

  assert.equal(
    resolveRelativePath('notes/sub/unit.md', '../assets/img%201.png#frag'),
    'notes/assets/img 1.png',
  );
  assert.equal(resolveRelativePath('notes/unit.md', '/root.md'), 'root.md');
});

test('file type and hidden segment checks', () => {
  assert.equal(isMarkdownFile('readme.md'), true);
  assert.equal(isMarkdownFile('doc.markdown'), true);
  assert.equal(isMarkdownFile('notes.txt'), true);
  assert.equal(isMarkdownFile('slides.pdf'), false);

  assert.equal(isImageFile('diagram.webp'), true);
  assert.equal(isImageFile('photo.avif'), true);
  assert.equal(isImageFile('bitmap.bmp'), true);
  assert.equal(isImageFile('notes.md'), false);

  assert.equal(isHiddenSegment('.git'), true);
  assert.equal(isHiddenSegment('node_modules'), true);
  assert.equal(isHiddenSegment('chapter1'), false);
});

test('filterWorkspaceEntries and buildSnippet', () => {
  const entries = [
    { id: 'math/algebra.md', name: 'algebra.md', folder: 'math' },
    { id: 'history/rome.md', name: 'rome.md', folder: 'history' },
  ];
  assert.equal(filterWorkspaceEntries(entries, 'alg').length, 1);
  assert.equal(filterWorkspaceEntries(entries, 'history').length, 1);

  const snippet = buildSnippet('Before text with KaTeX formula inside a long paragraph.', 17, 5);
  assert.ok(snippet.includes('KaTeX'));
});

test('uniqueTargetPath avoids collisions by appending numeric suffix', () => {
  const existing = new Set(['notes/doc.md', 'notes/doc (1).md', 'plain']);
  assert.equal(uniqueTargetPath(existing, 'notes/new.md'), 'notes/new.md');
  assert.equal(uniqueTargetPath(existing, 'notes/doc.md'), 'notes/doc (2).md');
  assert.equal(uniqueTargetPath(existing, 'plain'), 'plain (1)');
});

test('candidateRelativePaths resolves subfolder first then workspace root fallback', () => {
  assert.deepEqual(candidateRelativePaths('notes/unit1.md', 'assets/pic.png'), [
    'notes/assets/pic.png',
    'assets/pic.png',
  ]);
  assert.deepEqual(candidateRelativePaths('__external_1/unit1.md', './pic.png'), [
    '__external_1/pic.png',
    'pic.png',
  ]);
  assert.deepEqual(candidateRelativePaths('root.md', 'pic.png'), ['pic.png']);
});

test('workspace snapshots export and restore folder and external files without handles', async () => {
  const ws = createWorkspace();
  const folderRes = ws.restoreFolderFromSnapshot({
    name: 'Notes',
    items: [
      {
        id: 'sub/intro.md',
        name: 'intro.md',
        folder: 'sub',
        ext: '.md',
        type: 'text/markdown',
        lastModified: 1000,
        blob: new Blob(['# Intro\nHello Android'], { type: 'text/markdown' }),
      },
    ],
  });
  assert.equal(folderRes, 'restored');
  assert.equal(ws.workspaceName, 'Notes');
  assert.equal(ws.listEntries().length, 1);

  const exported = await ws.exportSnapshot();
  assert.equal(exported.name, 'Notes');
  assert.equal(exported.items.length, 1);
  assert.equal(exported.items[0].id, 'sub/intro.md');

  const ws2 = createWorkspace();
  assert.equal(ws2.restoreFolderFromSnapshot(exported), 'restored');
  const doc = await ws2.readDocument('sub/intro.md');
  assert.equal(doc.text, '# Intro\nHello Android');
  assert.equal(doc.readOnly, true);

  const extRes = await ws2.restoreFileFromSnapshot({
    name: 'loose.md',
    type: 'text/markdown',
    lastModified: 2000,
    blob: new Blob(['# Loose'], { type: 'text/markdown' }),
  });
  assert.equal(extRes.status, 'restored');
  assert.equal(extRes.doc.text, '# Loose');
  assert.equal(extRes.doc.inWorkspace, false);

  const extExported = await ws2.exportExternalSnapshot(extRes.doc.id);
  assert.equal(extExported.name, 'loose.md');
  assert.equal(new TextDecoder().decode(extExported.bytes), '# Loose');
});

test('handle_store falls back to localStorage for snapshots and recents when IndexedDB is unavailable', async () => {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const bytes = new TextEncoder().encode('# Android Test');
  await saveWorkspaceSnapshot({
    name: 'AndroidProj',
    items: [
      {
        id: 'readme.md',
        name: 'readme.md',
        folder: '',
        ext: '.md',
        type: 'text/markdown',
        lastModified: 123,
        bytes,
      },
    ],
  });
  const loadedWs = await loadWorkspaceSnapshot();
  assert.equal(loadedWs.name, 'AndroidProj');
  assert.equal(new TextDecoder().decode(loadedWs.items[0].bytes), '# Android Test');

  await addRecentEntry({ kind: 'folder', name: 'AndroidProj', snapshot: loadedWs });
  const recents = await loadRecents();
  assert.equal(recents.length, 1);
  assert.equal(recents[0].name, 'AndroidProj');
  const recentSnap = await loadRecentSnapshot(recents[0].id);
  assert.equal(recentSnap.name, 'AndroidProj');

  await saveExternalFileSnapshot({
    name: 'note.md',
    type: 'text/markdown',
    lastModified: 456,
    bytes,
  });
  const loadedExt = await loadExternalFileSnapshot();
  assert.equal(loadedExt.name, 'note.md');
  assert.equal(new TextDecoder().decode(loadedExt.bytes), '# Android Test');
  delete globalThis.localStorage;
});

test('a workspace copy is stored once, and its recent entry does not wait for it', async () => {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const snapshot = {
    name: 'Notes',
    items: [
      {
        id: 'a.md',
        name: 'a.md',
        folder: '',
        ext: '.md',
        type: 'text/markdown',
        lastModified: 1,
        bytes: new TextEncoder().encode('# A'),
      },
    ],
  };

  // Written first: a reload before the copy lands still finds the recent entry.
  await addRecentEntry({ kind: 'folder', name: 'Notes', hasSnapshot: true });
  assert.deepEqual(
    (await loadRecents()).map((r) => [r.id, r.hasSnapshot]),
    [['folder:Notes', true]],
  );
  assert.equal(await loadWorkspaceSnapshot(), null);

  // One copy (with the recent entry); the workspace only points to it.
  await saveWorkspaceSnapshot(snapshot);
  const copies = [...map.entries()].filter(([, v]) => v.includes('"b64"'));
  assert.deepEqual(
    copies.map(([k]) => k),
    ['momo_web_fb_recent_snapshot:folder:Notes'],
  );
  assert.equal(map.get('momo_web_fb_workspace_snapshot'), '{"ref":"folder:Notes"}');
  const restored = await loadWorkspaceSnapshot();
  assert.equal(new TextDecoder().decode(restored.items[0].bytes), '# A');
  assert.equal((await loadRecentSnapshot('folder:Notes')).name, 'Notes');

  // A copy saved by an older version (full snapshot under the workspace key) still loads.
  map.clear();
  map.set(
    'momo_web_fb_workspace_snapshot',
    JSON.stringify({ name: 'Old', items: [{ id: 'o.md', name: 'o.md', b64: btoa('# O') }] }),
  );
  assert.equal(new TextDecoder().decode((await loadWorkspaceSnapshot()).items[0].bytes), '# O');
  delete globalThis.localStorage;
});

test('resolveWorkspaceEntry resolves Markdown, PDF and image links and exportSnapshot batches items', async () => {
  const ws = createWorkspace({ extraExtensions: ['pdf'] });
  const items = [];
  for (let i = 1; i <= 12; i++) {
    items.push({
      id: `notes/doc-${i}.md`,
      name: `doc-${i}.md`,
      folder: 'notes',
      ext: 'md',
      type: 'text/markdown',
      lastModified: 100 + i,
      bytes: new TextEncoder().encode(`# Doc ${i}\nKeyword alpha-${i}`),
    });
  }
  items.push(
    {
      id: 'docs/guide.pdf',
      name: 'guide.pdf',
      folder: 'docs',
      ext: 'pdf',
      type: 'application/pdf',
      lastModified: 200,
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    },
    {
      id: 'notes/assets/chart.png',
      name: 'chart.png',
      folder: 'notes/assets',
      ext: 'png',
      type: 'image/png',
      lastModified: 300,
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    },
  );

  assert.equal(ws.restoreFolderFromSnapshot({ name: 'BigNotes', items }), 'restored');

  const mdEntry = ws.resolveWorkspaceEntry('notes/doc-1.md', 'doc-2.md#heading');
  assert.deepEqual(mdEntry, {
    id: 'notes/doc-2.md',
    name: 'doc-2.md',
    folder: 'notes',
    ext: 'md',
    isMarkdown: true,
  });

  const pdfEntry = ws.resolveWorkspaceEntry('notes/doc-1.md', '../docs/guide.pdf');
  assert.deepEqual(pdfEntry, {
    id: 'docs/guide.pdf',
    name: 'guide.pdf',
    folder: 'docs',
    ext: 'pdf',
    isMarkdown: false,
  });

  const imgEntry = ws.resolveWorkspaceEntry('notes/doc-1.md', 'assets/chart.png');
  assert.equal(imgEntry.id, 'notes/assets/chart.png');
  assert.equal(imgEntry.isMarkdown, false);

  // Cached content search returns expected matches across repeated queries
  const hits1 = await ws.searchContent('alpha-11');
  const hits2 = await ws.searchContent('alpha-11');
  assert.equal(hits1.length, 1);
  assert.equal(hits2[0].id, 'notes/doc-11.md');

  // Parallel batched exportSnapshot preserves all 14 items in deterministic order
  const exported = await ws.exportSnapshot();
  assert.equal(exported.items.length, 14);
  assert.equal(exported.items[0].id, 'notes/doc-1.md');
  assert.equal(exported.items[13].id, 'notes/assets/chart.png');

  // Incremental exportSnapshotItems exports only the specified subset of IDs
  const subset = await ws.exportSnapshotItems(['notes/doc-3.md', 'docs/guide.pdf']);
  assert.deepEqual(
    subset.map((e) => e.id),
    ['notes/doc-3.md', 'docs/guide.pdf'],
  );
});
