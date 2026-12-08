import test from 'node:test';
import assert from 'node:assert/strict';

import {
  basename,
  buildSnippet,
  candidateRelativePaths,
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
