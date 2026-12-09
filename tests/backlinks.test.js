import test from 'node:test';
import assert from 'node:assert/strict';

import { extractRelativeLinkPaths } from '../src/core/backlinks.js';
import { createWorkspace } from '../src/core/workspace.js';

function mdItem(id, text) {
  const parts = id.split('/');
  const name = parts[parts.length - 1];
  const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  return {
    id,
    name,
    folder,
    ext: '.md',
    type: 'text/markdown',
    lastModified: 1000,
    bytes: new TextEncoder().encode(text),
  };
}

test('extractRelativeLinkPaths handles encoded paths, angle brackets, anchors and ignores external URLs', () => {
  const found = extractRelativeLinkPaths(
    [
      'See [errors](unidad2/mis%20errores.md#top) and [other](<../unidad2/mis errores.md>).',
      'External [site](https://example.com/a.md) and [anchor](#section) do not count.',
    ].join('\n'),
  );
  assert.deepEqual(found, [
    { raw: 'unidad2/mis%20errores.md', decoded: 'unidad2/mis errores.md' },
    { raw: '../unidad2/mis errores.md', decoded: '../unidad2/mis errores.md' },
  ]);
});

test('workspace.backlinksTo lists only notes whose links resolve to the open target', async () => {
  const ws = createWorkspace();
  ws.restoreFolderFromSnapshot({
    name: 'Notes',
    items: [
      mdItem('unidad2/mis errores.md', '# Errores'),
      mdItem('repaso.md', 'Ver [errores](unidad2/mis%20errores.md#top)'),
      mdItem('unidad1/intro.md', 'Ver [esto](<../unidad2/mis errores.md>)'),
      // Plain text mention without a link does not count
      mdItem('otro/notas.md', 'Hablamos de mis errores.md ayer.'),
      // Namesake in another folder + link resolving to that namesake do not count
      mdItem('otro/mis errores.md', '# Otros'),
      mdItem('otro/ref.md', '[x](mis%20errores.md)'),
    ],
  });

  const backlinks = await ws.backlinksTo('unidad2/mis errores.md');
  assert.deepEqual(
    backlinks.map((e) => ({ id: e.id, name: e.name, folder: e.folder })),
    [
      { id: 'unidad1/intro.md', name: 'intro.md', folder: 'unidad1' },
      { id: 'repaso.md', name: 'repaso.md', folder: '' },
    ],
  );

  // External file outside workspace returns empty backlinks
  const ext = await ws.restoreFileFromSnapshot({
    name: 'outside.md',
    type: 'text/markdown',
    lastModified: 2000,
    bytes: new TextEncoder().encode('# Outside'),
  });
  assert.deepEqual(await ws.backlinksTo(ext.doc.id), []);
});
