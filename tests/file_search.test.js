import test from 'node:test';
import assert from 'node:assert/strict';

import { searchFiles } from '../src/core/file_search.js';

const ENTRIES = [
  { id: 'physics/Cinematica.md', name: 'Cinematica.md', folder: 'physics', ext: '.md' },
  { id: 'notes/cine.md', name: 'cine.md', folder: 'notes', ext: '.md' },
  { id: 'archive/my-cine-notes.md', name: 'my-cine-notes.md', folder: 'archive', ext: '.md' },
  { id: 'cine/overview.md', name: 'overview.md', folder: 'cine', ext: '.md' },
];

test('searchFiles ranks prefix > name substring > path substring > fuzzy in-order', () => {
  const cine = searchFiles(ENTRIES, 'cine');
  assert.deepEqual(
    cine.map((e) => e.id),
    [
      'notes/cine.md',
      'physics/Cinematica.md',
      'archive/my-cine-notes.md',
      'cine/overview.md',
    ],
  );

  // Fuzzy letters in order: 'cnmt' matches 'Cinematica.md'
  const fuzzy = searchFiles(ENTRIES, 'cnmt');
  assert.deepEqual(
    fuzzy.map((e) => e.id),
    ['physics/Cinematica.md'],
  );

  // Empty query returns all entries sorted by length then alphabetically
  const all = searchFiles(ENTRIES, '   ');
  assert.equal(all.length, 4);

  // Unmatched query returns empty array
  assert.deepEqual(searchFiles(ENTRIES, 'zzzz'), []);
});
