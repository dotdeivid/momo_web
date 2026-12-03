import test from 'node:test';
import assert from 'node:assert/strict';

import { createDocumentSession } from '../src/core/document_session.js';

test('session tracks dirty state, CRLF line endings and readOnly mode', () => {
  const s = createDocumentSession();
  assert.equal(s.name, 'Untitled');
  assert.equal(s.mode, 'edit');
  assert.equal(s.isDirty, false);

  s.load({
    id: 'notes/a.md',
    name: 'a.md',
    text: 'line1\r\nline2',
    readOnly: false,
  });
  assert.equal(s.mode, 'preview');
  assert.equal(s.text, 'line1\nline2');
  assert.equal(s.isDirty, false);

  s.applyAtomic({ text: 'line1\nline2!', start: 12, end: 12 });
  assert.equal(s.isDirty, true);
  assert.equal(s.textForSave, 'line1\r\nline2!');

  s.markSaved({ id: 'notes/a.md', name: 'a.md' });
  assert.equal(s.isDirty, false);

  s.markReadOnly();
  assert.equal(s.readOnly, true);
});

test('undo and redo coalesce rapid typing and preserve atomic steps', () => {
  const s = createDocumentSession();
  s.newDocument();

  s.recordTyping({ text: 'a', start: 1, end: 1 }, 1000);
  s.recordTyping({ text: 'ab', start: 2, end: 2 }, 1100);
  s.recordTyping({ text: 'abc', start: 3, end: 3 }, 1200);
  assert.equal(s.canUndo, true);

  // Coalesced burst undoes in one step.
  assert.equal(s.undo(), true);
  assert.equal(s.text, '');
  assert.equal(s.redo(), true);
  assert.equal(s.text, 'abc');

  // Atomic operation creates its own undo step.
  s.applyAtomic({ text: '**abc**', start: 2, end: 5 });
  assert.equal(s.undo(), true);
  assert.equal(s.text, 'abc');
});
