import test from 'node:test';
import assert from 'node:assert/strict';

import { createSettingsStore } from '../src/core/storage.js';
import { createDocumentTabs } from '../src/core/document_tabs.js';

function withMockLocalStorage(fn) {
  const map = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  };
  try {
    return fn(map);
  } finally {
    globalThis.window = prevWindow;
  }
}

test('document tabs isolate sessions, drafts, viewers, rename/delete and persistence', () => {
  withMockLocalStorage(() => {
    const store = createSettingsStore();
    const tabs = createDocumentTabs({ store });

    // Starts on empty Welcome tab (tab strip hidden until doc/viewer/2nd tab opens)
    assert.equal(tabs.count, 1);
    assert.equal(tabs.showTabs, false);
    assert.equal(tabs.active.hasDoc, false);

    // First addTab promotes empty Welcome tab to Untitled edit document
    tabs.addTab();
    assert.equal(tabs.count, 1);
    assert.equal(tabs.showTabs, true);
    assert.equal(tabs.active.hasDoc, true);
    tabs.active.session.recordTyping({ text: '# First tab', start: 11, end: 11 });

    // Second addTab creates an independent tab with distinct untitledDraftKey and undo stack
    tabs.addTab();
    assert.equal(tabs.count, 2);
    assert.equal(tabs.activeIndex, 1);
    assert.notEqual(tabs.tabs[0].untitledDraftKey, tabs.tabs[1].untitledDraftKey);
    assert.equal(tabs.active.session.text, '');
    assert.equal(tabs.active.session.canUndo, false);

    // Load a file in tab 1 and open an inline viewer over it
    tabs.active.session.load({ id: 'notes/b.md', name: 'b.md', text: 'Hello B' });
    assert.equal(tabs.indexOfFileId('notes/b.md'), 1);

    tabs.showViewer({ id: 'docs/spec.pdf', name: 'spec.pdf', ext: '.pdf' });
    assert.equal(tabs.active.label, 'spec.pdf');
    assert.equal(tabs.active.isDirty, false);
    assert.equal(tabs.indexOfFileId('docs/spec.pdf'), 1);
    assert.equal(tabs.indexOfFileId('notes/b.md'), 1);

    assert.equal(tabs.closeViewer(), true);
    assert.equal(tabs.active.label, 'b.md');

    // Rename updates tab session & persisted tabs
    tabs.handleFileRenamed('notes/b.md', 'notes/b-renamed.md', 'b-renamed.md');
    assert.equal(tabs.active.fileId, 'notes/b-renamed.md');
    assert.equal(tabs.active.label, 'b-renamed.md');

    // Reload from persisted store
    const reloaded = createDocumentTabs({ store: createSettingsStore() });
    assert.equal(reloaded.count, 2);
    assert.equal(reloaded.activeIndex, 1);
    assert.equal(reloaded.active.restoreFileId, 'notes/b-renamed.md');

    // Deleting background file removes its tab; closing remaining tab resets cleanly to Welcome
    reloaded.select(0);
    const delRes = reloaded.handleFileDeleted('notes/b-renamed.md');
    assert.equal(delRes.activeAffected, false);
    assert.equal(reloaded.count, 1);

    reloaded.closeAt(0);
    assert.equal(reloaded.count, 1);
    assert.equal(reloaded.active.hasDoc, false);
    assert.equal(reloaded.showTabs, false);
  });
});
