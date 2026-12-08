import test from 'node:test';
import assert from 'node:assert/strict';

import { createSettingsStore } from '../src/core/storage.js';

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

test('settings store persists appearance, positions, pdfOriginal, session, and drafts', () => {
  withMockLocalStorage(() => {
    const store1 = createSettingsStore();
    store1.saveAppearance({
      themeId: 'graphite',
      fontId: 'nunito',
      styleId: 'desk',
      textScale: 1.2,
    });
    store1.setPosition('notes/unit1.md', 42);
    store1.setPdfOriginal('slides.pdf', true);
    store1.saveSession({
      lastFileId: 'notes/unit1.md',
      lastMode: 'edit',
      currentFolder: 'notes',
      sidebarOpen: false,
    });
    store1.saveDraft({ key: 'notes/unit1.md', name: 'unit1.md', text: 'unsaved text' });

    // Simulate page reload by creating a fresh store instance backed by the same localStorage.
    const store2 = createSettingsStore();
    assert.deepEqual(store2.loadAppearance(), {
      themeId: 'graphite',
      fontId: 'nunito',
      styleId: 'desk',
      textScale: 1.2,
    });
    assert.equal(store2.getPosition('notes/unit1.md'), 42);
    assert.equal(store2.isPdfOriginal('slides.pdf'), true);
    assert.deepEqual(store2.loadSession(), {
      lastFileId: 'notes/unit1.md',
      lastMode: 'edit',
      currentFolder: 'notes',
      sidebarOpen: false,
    });
    const draft = store2.getDraft();
    assert.equal(draft.key, 'notes/unit1.md');
    assert.equal(draft.text, 'unsaved text');

    store2.clearWorkspaceSession();
    assert.equal(store2.loadSession().lastFileId, null);
    assert.equal(store2.loadSession().currentFolder, '');

    store2.clearDraft();
    assert.equal(store2.getDraft(), null);
  });
});
